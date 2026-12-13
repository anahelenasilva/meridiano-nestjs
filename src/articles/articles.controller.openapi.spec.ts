import { DECORATORS } from '@nestjs/swagger';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ArticlesController } from './articles.controller';
import { ArticleResponseDto } from './dto/article-response.dto';

type ApiResponses = Record<string, { type?: unknown }>;

interface OpenApiDocument {
  paths: Record<
    string,
    Record<
      string,
      {
        responses: Record<
          string,
          { content?: { 'application/json'?: { schema?: { $ref?: string } } } }
        >;
      }
    >
  >;
  components: {
    schemas: Record<string, { properties: Record<string, unknown> }>;
  };
}

const ARTICLE_FIELDS = [
  'archived_at',
  'categories',
  'created_at',
  'custom_prompt',
  'feed_profile',
  'feed_source',
  'id',
  'image_url',
  'impact_rating',
  'processed_content',
  'published_date',
  'raw_content',
  'title',
  'url',
];

const ARTICLE_ROUTES = [
  {
    handler: 'updateArticle',
    path: '/api/articles/{id}',
    verb: 'patch',
    status: '200',
  },
  {
    handler: 'archiveArticle',
    path: '/api/articles/{id}/archive',
    verb: 'post',
    status: '201',
  },
  {
    handler: 'unarchiveArticle',
    path: '/api/articles/{id}/archive',
    verb: 'delete',
    status: '200',
  },
] as const;

const openApi = JSON.parse(
  readFileSync(join(__dirname, '../../openapi.json'), 'utf8'),
) as OpenApiDocument;

describe('ArticlesController OpenAPI responses', () => {
  it.each(ARTICLE_ROUTES)(
    '$handler declares ArticleResponseDto for its $status',
    ({ handler, status }) => {
      const responses = Reflect.getMetadata(
        DECORATORS.API_RESPONSE,
        ArticlesController.prototype[handler],
      ) as ApiResponses;

      expect(responses[status].type).toBe(ArticleResponseDto);
    },
  );

  it.each(ARTICLE_ROUTES)(
    'openapi.json gives $verb $path a JSON ArticleResponseDto body on $status',
    ({ path, verb, status }) => {
      const response = openApi.paths[path][verb].responses[status];

      expect(response.content?.['application/json']?.schema?.$ref).toBe(
        '#/components/schemas/ArticleResponseDto',
      );
    },
  );

  it('openapi.json lists every article field in ArticleResponseDto', () => {
    const properties = openApi.components.schemas.ArticleResponseDto.properties;

    expect(Object.keys(properties).sort()).toEqual(ARTICLE_FIELDS);
  });
});
