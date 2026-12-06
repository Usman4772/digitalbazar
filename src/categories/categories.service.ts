import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Category, CategoryDocument } from './schemas/category.schema.js';

const SEED_CATEGORIES = [
  { name: 'Clothing', slug: 'clothing' },
  { name: 'Shoes', slug: 'shoes' },
  { name: 'Handbags', slug: 'handbags' },
  { name: 'Accessories', slug: 'accessories' },
  { name: 'Perfumes', slug: 'perfumes' },
  { name: 'Gifts', slug: 'gifts' },
  { name: 'Jewelry', slug: 'jewelry' },
  { name: 'Furniture & home', slug: 'furniture' },
  { name: 'Tech & audio', slug: 'audio' },
] as const;

@Injectable()
export class CategoriesService implements OnModuleInit {
  constructor(
    @InjectModel(Category.name)
    private readonly categoryModel: Model<CategoryDocument>,
  ) {}

  async onModuleInit() {
    const count = await this.categoryModel.estimatedDocumentCount();
    if (count > 0) return;

    await this.categoryModel.insertMany([...SEED_CATEGORIES]);
  }

  findAll() {
    return this.categoryModel.find().sort({ name: 1 }).lean().exec();
  }

  findById(id: string) {
    return this.categoryModel.findById(id).lean().exec();
  }

  findBySlug(slug: string) {
    return this.categoryModel.findOne({ slug: slug.toLowerCase() }).lean().exec();
  }
}
