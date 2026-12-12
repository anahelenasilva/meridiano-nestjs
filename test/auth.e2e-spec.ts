import { RateLimitGuard } from '@libs/rate-limit';
import {
  DynamicModule,
  INestApplication,
  Module,
  ValidationPipe,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { mock, MockProxy } from 'jest-mock-extended';
import request from 'supertest';
import { App } from 'supertest/types';
import { AuthModule } from '../src/auth/auth.module';
import { ConfigService } from '../src/config/config.service';
import { User } from '../src/users/user.entity';
import { UsersModule } from '../src/users/users.module';
import { UsersService } from '../src/users/users.service';

const MOCK_USER_PASSWORD = 'TestPass123';
const MOCK_USER_HASHED_PASSWORD = bcrypt.hashSync(MOCK_USER_PASSWORD, 10);

const mockUser: User = {
  id: 'test-user-id-123',
  email: 'test@example.com',
  username: 'testuser',
  password: MOCK_USER_HASHED_PASSWORD,
  isEmailVerified: true,
  created_at: new Date('2024-01-01'),
};

const mockUserWithoutPassword: User = {
  ...mockUser,
  password: undefined,
  isEmailVerified: false,
};

const createMockUsersService = (): MockProxy<UsersService> => {
  const mockService = mock<UsersService>();
  mockService.getUserByEmail.mockImplementation(
    (email: string, includePassword?: boolean) => {
      if (email === mockUser.email) {
        if (includePassword) {
          return Promise.resolve(mockUser);
        }
        return Promise.resolve({ ...mockUser, password: undefined });
      }
      return Promise.resolve(null);
    },
  );

  mockService.getUserById.mockImplementation((userId: string) => {
    if (userId === mockUser.id) {
      return Promise.resolve({ ...mockUser, password: undefined });
    }
    return Promise.resolve(null);
  });
  return mockService;
};

@Module({})
class GlobalConfigModuleStandIn {}

const buildGlobalConfigModuleStandIn = (
  mockConfigService: MockProxy<ConfigService>,
): DynamicModule => ({
  module: GlobalConfigModuleStandIn,
  global: true,
  providers: [{ provide: ConfigService, useValue: mockConfigService }],
  exports: [ConfigService],
});

@Module({})
class UsersModuleWithoutDatabase {}

const buildUsersModuleWithoutDatabase = (
  mockUsersService: MockProxy<UsersService>,
): DynamicModule => ({
  module: UsersModuleWithoutDatabase,
  providers: [{ provide: UsersService, useValue: mockUsersService }],
  exports: [UsersService],
});

describe('Authentication (e2e)', () => {
  let app: INestApplication<App>;
  let moduleFixture: TestingModule;
  let mockUsersService: ReturnType<typeof createMockUsersService>;
  let originalJwtSecret: string | undefined;

  beforeAll(async () => {
    originalJwtSecret = process.env.JWT_SECRET;

    process.env.JWT_SECRET = 'test-jwt-secret-key-for-e2e-tests';

    mockUsersService = createMockUsersService();

    const mockConfigService = mock<ConfigService>();
    mockConfigService.getJwtSecret.mockImplementation(() => {
      const secret = process.env.JWT_SECRET;
      if (!secret) {
        throw new Error(
          'JWT_SECRET is required but not found in environment variables',
        );
      }
      return secret;
    });

    moduleFixture = await Test.createTestingModule({
      imports: [buildGlobalConfigModuleStandIn(mockConfigService), AuthModule],
    })
      .overrideModule(UsersModule)
      .useModule(buildUsersModuleWithoutDatabase(mockUsersService))
      .overrideGuard(RateLimitGuard)
      .useValue({
        canActivate: () => true,
      })
      .compile();

    app = moduleFixture.createNestApplication();

    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );

    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
    await moduleFixture.close();
    mockUsersService.getUserByEmail.mockClear();
    mockUsersService.getUserById.mockClear();
    jest.clearAllMocks();

    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });

  describe('POST /api/auth/login', () => {
    it('should return 201 and JWT token for valid credentials', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({
          email: mockUser.email,
          password: MOCK_USER_PASSWORD,
        })
        .expect(201);

      expect(response.body).toHaveProperty('access_token');
      expect(response.body).toHaveProperty('user');

      const token = response.body.access_token;
      expect(token).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);

      const jwtService = moduleFixture.get<JwtService>(JwtService);
      const verified = jwtService.verify<{
        sub: string;
        email: string;
        iat: number;
        exp: number;
      }>(token, {
        secret: process.env.JWT_SECRET,
      });
      expect(verified).toHaveProperty('sub', mockUser.id);
      expect(verified).toHaveProperty('email', mockUser.email);
      expect(verified).toHaveProperty('iat');
      expect(verified).toHaveProperty('exp');

      expect(response.body.user).toEqual({
        id: mockUser.id,
        email: mockUser.email,
        username: mockUser.username,
      });

      expect(response.body.user).not.toHaveProperty('password');

      expect(mockUsersService.getUserByEmail).toHaveBeenCalledWith(
        mockUser.email,
        true,
      );
    });

    it('should return 401 for invalid password', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({
          email: mockUser.email,
          password: 'WrongPassword123',
        })
        .expect(401);

      expect(response.body).toHaveProperty('message');
      expect(response.body.message).toBe('Failed to login');

      expect(mockUsersService.getUserByEmail).toHaveBeenCalledWith(
        mockUser.email,
        true,
      );

      expect(response.body).not.toHaveProperty('access_token');
    });

    it('should return 401 for non-existent user', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({
          email: 'nonexistent@example.com',
          password: 'SomePassword123',
        })
        .expect(401);

      expect(response.body).toHaveProperty('message');
      expect(response.body.message).toBe('Failed to login');

      expect(mockUsersService.getUserByEmail).toHaveBeenCalledWith(
        'nonexistent@example.com',
        true,
      );

      expect(response.body).not.toHaveProperty('access_token');
    });

    it('should be accessible without authentication', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({
          email: mockUser.email,
          password: MOCK_USER_PASSWORD,
        })
        .expect(201);
    });

    it('should return 400 for missing email', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({
          password: MOCK_USER_PASSWORD,
        })
        .expect(400);
    });

    it('should return 400 for missing password', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({
          email: mockUser.email,
        })
        .expect(400);
    });

    it('should return 400 for invalid email format', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({
          email: 'not-an-email',
          password: MOCK_USER_PASSWORD,
        })
        .expect(400);
    });

    it('should return 401 for user without password', async () => {
      mockUsersService.getUserByEmail.mockResolvedValueOnce(
        mockUserWithoutPassword,
      );

      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({
          email: mockUser.email,
          password: MOCK_USER_PASSWORD,
        })
        .expect(401);
    });
  });
});
