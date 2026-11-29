import { IsCategoryNamesArray } from '../../categories/category-names';

export class SetChannelCategoriesDto {
  @IsCategoryNamesArray()
  categoryNames: string[];
}
