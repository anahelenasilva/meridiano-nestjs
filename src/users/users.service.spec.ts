import { DatabaseService } from '@libs/database';
import { InternalServerErrorException } from '@nestjs/common';
import { mock } from 'jest-mock-extended';
import { UsersService } from './users.service';

const USER_ROW = {
  id: 'user-1',
  email: 'ana@example.com',
  username: 'ana',
  is_email_verified: true,
  created_at: '2026-09-01T12:00:00.000Z',
};

const returnsRow =
  (row: unknown) =>
  (
    sql: string,
    params: unknown[],
    callback: (err: Error | null, row?: unknown) => void,
  ) => {
    callback(null, row);
  };

describe('UsersService', () => {
  const mockDatabaseService = mock<DatabaseService>();
  const mockDb = {
    get: jest.fn(),
  };
  let service: UsersService;

  beforeEach(() => {
    mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);
    service = new UsersService(mockDatabaseService);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  describe('getUserById', () => {
    it('queries the users table by id', async () => {
      mockDb.get.mockImplementationOnce(returnsRow(USER_ROW));

      await service.getUserById('user-1');

      expect(mockDb.get).toHaveBeenCalledWith(
        'SELECT id, email, username, is_email_verified, created_at FROM users WHERE id = ?',
        ['user-1'],
        expect.any(Function),
      );
    });

    it('maps the row to a user with a Date created_at', async () => {
      mockDb.get.mockImplementationOnce(returnsRow(USER_ROW));

      await expect(service.getUserById('user-1')).resolves.toStrictEqual({
        id: 'user-1',
        email: 'ana@example.com',
        username: 'ana',
        isEmailVerified: true,
        created_at: new Date('2026-09-01T12:00:00.000Z'),
      });
    });

    it('logs the query failure', async () => {
      const error = new Error('db down');
      mockDb.get.mockImplementationOnce((sql, params, callback) => {
        callback(error);
      });

      await service.getUserById('user-1').catch(() => undefined);

      expect(console.error).toHaveBeenCalledWith(
        'Error fetching user by id:',
        error,
      );
    });

    it('resolves null when no user matches', async () => {
      mockDb.get.mockImplementationOnce((sql, params, callback) => {
        callback(null, undefined);
      });

      await expect(service.getUserById('missing')).resolves.toBeNull();
    });

    it('maps a query failure to an InternalServerErrorException', async () => {
      mockDb.get.mockImplementationOnce((sql, params, callback) => {
        callback(new Error('db down'));
      });

      await expect(service.getUserById('user-1')).rejects.toThrow(
        new InternalServerErrorException('Failed to fetch user'),
      );
    });

    it('rejects instead of throwing when the database is not initialized', async () => {
      mockDatabaseService.getDbConnection.mockImplementationOnce(() => {
        throw new Error('Database not initialized. Call initDb() first.');
      });

      await expect(service.getUserById('user-1')).rejects.toThrow(
        new Error('Database not initialized. Call initDb() first.'),
      );
    });
  });

  describe('getUserByEmail', () => {
    it('selects every field but the password by default', async () => {
      mockDb.get.mockImplementationOnce(returnsRow(USER_ROW));

      await service.getUserByEmail('ana@example.com');

      expect(mockDb.get).toHaveBeenCalledWith(
        'SELECT id, email, username, is_email_verified, created_at FROM users WHERE email = ?',
        ['ana@example.com'],
        expect.any(Function),
      );
    });

    it('selects the password when asked', async () => {
      mockDb.get.mockImplementationOnce(returnsRow(USER_ROW));

      await service.getUserByEmail('ana@example.com', true);

      expect(mockDb.get).toHaveBeenCalledWith(
        'SELECT id, email, username, is_email_verified, password, created_at FROM users WHERE email = ?',
        ['ana@example.com'],
        expect.any(Function),
      );
    });

    it('maps the row to a user with a Date created_at', async () => {
      mockDb.get.mockImplementationOnce(returnsRow(USER_ROW));

      await expect(
        service.getUserByEmail('ana@example.com'),
      ).resolves.toStrictEqual({
        id: 'user-1',
        email: 'ana@example.com',
        username: 'ana',
        isEmailVerified: true,
        created_at: new Date('2026-09-01T12:00:00.000Z'),
      });
    });

    it('leaves the password out when asked but the row has none', async () => {
      mockDb.get.mockImplementationOnce(returnsRow(USER_ROW));

      const user = await service.getUserByEmail('ana@example.com', true);

      expect(user).not.toHaveProperty('password');
    });

    it('resolves null when no user matches', async () => {
      mockDb.get.mockImplementationOnce(returnsRow(undefined));

      await expect(
        service.getUserByEmail('missing@example.com'),
      ).resolves.toBeNull();
    });

    it('logs a query failure and maps it to an InternalServerErrorException', async () => {
      const error = new Error('db down');
      mockDb.get.mockImplementationOnce((sql, params, callback) => {
        callback(error);
      });

      await expect(service.getUserByEmail('ana@example.com')).rejects.toThrow(
        new InternalServerErrorException('Failed to fetch user'),
      );
      expect(console.error).toHaveBeenCalledWith(
        'Error fetching user by email:',
        error,
      );
    });

    it('includes the password only when asked', async () => {
      const returnsRowWithPassword = (
        sql: string,
        params: unknown[],
        callback: (err: Error | null, row?: unknown) => void,
      ) => {
        callback(null, { ...USER_ROW, password: 'hashed' });
      };
      mockDb.get
        .mockImplementationOnce(returnsRowWithPassword)
        .mockImplementationOnce(returnsRowWithPassword);

      const withPassword = await service.getUserByEmail(
        'ana@example.com',
        true,
      );
      const withoutPassword = await service.getUserByEmail('ana@example.com');

      expect(withPassword?.password).toBe('hashed');
      expect(withoutPassword).not.toHaveProperty('password');
    });
  });
});
