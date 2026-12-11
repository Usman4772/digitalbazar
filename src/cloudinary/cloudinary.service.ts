import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Readable } from 'node:stream';
import {
  v2 as cloudinary,
  UploadApiOptions,
  UploadApiResponse,
} from 'cloudinary';

const LOGO_TRANSFORMATION = [
  { width: 800, height: 800, crop: 'limit' },
  { quality: 'auto', fetch_format: 'auto' },
];

/** Wide banner: keep the full image, cap at 2000px wide. */
export const COVER_TRANSFORMATION = [
  { width: 2000, crop: 'limit' },
  { quality: 'auto', fetch_format: 'auto' },
];

@Injectable()
export class CloudinaryService {
  constructor(private readonly config: ConfigService) {
    cloudinary.config({
      cloud_name: this.config.getOrThrow<string>('CLOUDINARY_CLOUD_NAME'),
      api_key: this.config.getOrThrow<string>('CLOUDINARY_API_KEY'),
      api_secret: this.config.getOrThrow<string>('CLOUDINARY_API_SECRET'),
      secure: true,
    });
  }

  uploadImage(
    file: Express.Multer.File,
    folder = 'business-logos',
    transformation: UploadApiOptions['transformation'] = LOGO_TRANSFORMATION,
  ): Promise<UploadApiResponse> {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: 'image',
          transformation,
        },
        (error, result) => {
          if (error || !result) {
            reject(
              error ??
                new InternalServerErrorException('Cloudinary upload failed'),
            );
            return;
          }
          resolve(result);
        },
      );

      Readable.from(file.buffer).pipe(stream);
    });
  }
}
