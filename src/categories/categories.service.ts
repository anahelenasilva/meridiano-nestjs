import { DatabaseService, execute, queryAll, queryOne } from '@libs/database';
import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { pickCategoryColor } from './category-colors';
import { Category, CategoryWithChannelCount } from './domain/category';
import {
  CategoryRow,
  mapCategoryRow as mapRow,
} from './domain/map-category-row';

function isUniqueViolation(err: Error): boolean {
  const withCode = err as Error & { code?: string };
  return (
    withCode.code === '23505' ||
    err.message.includes('duplicate key value') ||
    err.message.includes('UNIQUE constraint')
  );
}

@Injectable()
export class CategoriesService {
  constructor(private readonly databaseService: DatabaseService) {}

  async listCategories(): Promise<CategoryWithChannelCount[]> {
    const rows = await queryAll<CategoryRow & { channel_count: string }>(
      this.databaseService.getDbConnection(),
      `
        SELECT
          c.id,
          c.name,
          c.color,
          c.created_at,
          c.updated_at,
          COUNT(cc.channel_id) AS channel_count
        FROM categories c
        LEFT JOIN channel_categories cc ON cc.category_id = c.id
        GROUP BY c.id
        ORDER BY LOWER(c.name)
        `,
    );

    return rows.map((row) => ({
      ...mapRow(row),
      channelCount: Number(row.channel_count),
    }));
  }

  async getCategoryByName(name: string): Promise<Category | null> {
    const db = this.databaseService.getDbConnection();
    let row: CategoryRow | undefined;
    try {
      row = await queryOne<CategoryRow>(
        db,
        'SELECT id, name, color, created_at, updated_at FROM categories WHERE LOWER(name) = LOWER(?)',
        [name],
      );
    } catch {
      throw new InternalServerErrorException('Failed to look up category');
    }

    return row ? mapRow(row) : null;
  }

  private async getUsedColors(): Promise<string[]> {
    const rows = await queryAll<{ color: string }>(
      this.databaseService.getDbConnection(),
      'SELECT DISTINCT color FROM categories',
    );

    return rows.map((row) => row.color);
  }

  async createCategory(name: string): Promise<Category> {
    const color = pickCategoryColor(await this.getUsedColors());

    const db = this.databaseService.getDbConnection();
    let row: CategoryRow | undefined;
    try {
      row = await queryOne<CategoryRow>(
        db,
        `
        INSERT INTO categories (name, color)
        VALUES (?, ?)
        RETURNING id, name, color, created_at, updated_at
        `,
        [name, color],
      );
    } catch (err) {
      throw isUniqueViolation(err as Error)
        ? new ConflictException(`A category named "${name}" already exists`)
        : new InternalServerErrorException('Failed to create category');
    }

    if (!row) {
      throw new InternalServerErrorException(
        `Creating category "${name}" returned no row`,
      );
    }

    return mapRow(row);
  }

  async renameCategory(id: string, name: string): Promise<Category> {
    const db = this.databaseService.getDbConnection();
    let row: CategoryRow | undefined;
    try {
      row = await queryOne<CategoryRow>(
        db,
        `
        UPDATE categories
        SET name = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
        RETURNING id, name, color, created_at, updated_at
        `,
        [name, id],
      );
    } catch (err) {
      throw isUniqueViolation(err as Error)
        ? new ConflictException(`A category named "${name}" already exists`)
        : new InternalServerErrorException('Failed to rename category');
    }

    if (!row) {
      throw new NotFoundException(`Category ${id} not found`);
    }

    return mapRow(row);
  }

  async deleteCategory(id: string): Promise<void> {
    const db = this.databaseService.getDbConnection();
    let changes: number;
    try {
      changes = await execute(db, 'DELETE FROM categories WHERE id = ?', [id]);
    } catch {
      throw new InternalServerErrorException('Failed to delete category');
    }

    if (changes === 0) {
      throw new NotFoundException(`Category ${id} not found`);
    }
  }
}
