import { IsCategoryNamesArray } from '../../categories/category-names.decorator';

export class SetChannelCategoriesDto {
  @IsCategoryNamesArray()
  categoryNames: string[];
}
