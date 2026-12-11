import {
  DatabaseConnection,
  DatabaseService,
  execute,
  queryAll,
  SqlParams,
} from '@libs/database';
import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { Category, CategoryRow, mapCategoryRow } from '../categories/category';

@Injectable()
export class ChannelCategoriesService {
  constructor(private readonly databaseService: DatabaseService) {}

  async getCategoriesForChannel(channelId: string): Promise<Category[]> {
    const rows = await this.loadRows<CategoryRow>(
      `
        SELECT c.id, c.name, c.color, c.created_at, c.updated_at
        FROM channel_categories cc
        JOIN categories c ON c.id = cc.category_id
        WHERE cc.channel_id = ?
        ORDER BY LOWER(c.name)
        `,
      [channelId],
    );

    return rows.map(mapCategoryRow);
  }

  async getCategoriesForChannels(
    channelIds: string[],
  ): Promise<Map<string, Category[]>> {
    if (channelIds.length === 0) {
      return new Map();
    }

    const rows = await this.loadRows<CategoryRow & { channel_id: string }>(
      `
        SELECT cc.channel_id, c.id, c.name, c.color, c.created_at, c.updated_at
        FROM channel_categories cc
        JOIN categories c ON c.id = cc.category_id
        WHERE cc.channel_id = ANY(?)
        ORDER BY LOWER(c.name)
        `,
      [channelIds],
    );

    const byChannel = new Map<string, Category[]>();
    for (const row of rows) {
      const categories = byChannel.get(row.channel_id) ?? [];
      categories.push(mapCategoryRow(row));
      byChannel.set(row.channel_id, categories);
    }

    return byChannel;
  }

  async replaceChannelCategories(
    channelId: string,
    categoryIds: string[],
  ): Promise<void> {
    await this.databaseService
      .transaction(async (db) => {
        const currentIds = await this.getCurrentCategoryIds(db, channelId);
        const currentSet = new Set(currentIds);
        const nextSet = new Set(categoryIds);

        const toRemove = currentIds.filter((id) => !nextSet.has(id));
        const toAdd = categoryIds.filter((id) => !currentSet.has(id));

        if (toRemove.length > 0) {
          await this.removeAssignments(db, channelId, toRemove);
        }

        if (toAdd.length > 0) {
          await this.addAssignments(db, channelId, toAdd);
        }
      })
      .catch((err: unknown) => {
        if (err instanceof InternalServerErrorException) {
          throw err;
        }
        console.error(
          `Error replacing categories of channel ${channelId}:`,
          err,
        );
        throw new InternalServerErrorException(
          'Failed to update channel categories',
        );
      });
  }

  private async getCurrentCategoryIds(
    db: DatabaseConnection,
    channelId: string,
  ): Promise<string[]> {
    const rows = await this.loadRows<{ category_id: string }>(
      'SELECT category_id FROM channel_categories WHERE channel_id = ?',
      [channelId],
      db,
    );

    return rows.map((row) => row.category_id);
  }

  private async removeAssignments(
    db: DatabaseConnection,
    channelId: string,
    categoryIds: string[],
  ): Promise<void> {
    await this.writeAssignments(
      db,
      'DELETE FROM channel_categories WHERE channel_id = ? AND category_id = ANY(?)',
      [channelId, categoryIds],
    );
  }

  private async addAssignments(
    db: DatabaseConnection,
    channelId: string,
    categoryIds: string[],
  ): Promise<void> {
    const placeholders = categoryIds.map(() => '(?, ?)').join(', ');
    const params = categoryIds.flatMap((categoryId) => [channelId, categoryId]);

    // execute() appends `RETURNING id` to an INSERT without one, and this table has no id.
    await this.writeAssignments(
      db,
      `
        INSERT INTO channel_categories (channel_id, category_id)
        VALUES ${placeholders}
        ON CONFLICT DO NOTHING
        RETURNING channel_id
        `,
      params,
    );
  }

  private async loadRows<T>(
    sql: string,
    params: SqlParams,
    db: DatabaseConnection = this.databaseService.getDbConnection(),
  ): Promise<T[]> {
    try {
      return await queryAll<T>(db, sql, params);
    } catch {
      throw new InternalServerErrorException(
        'Failed to load channel categories',
      );
    }
  }

  private async writeAssignments(
    db: DatabaseConnection,
    sql: string,
    params: SqlParams,
  ): Promise<void> {
    try {
      await execute(db, sql, params);
    } catch {
      throw new InternalServerErrorException(
        'Failed to update channel categories',
      );
    }
  }
}
