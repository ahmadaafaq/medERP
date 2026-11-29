import { Injectable, Logger, ForbiddenException, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { S3Client } from '@aws-sdk/client-s3';

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);
  private s3Client: S3Client | null = null;
  private s3Module: typeof import('@aws-sdk/client-s3') | null = null;
  private presignerModule: typeof import('@aws-sdk/s3-request-presigner') | null = null;

  constructor(private readonly configService: ConfigService) {}

  private loadS3Modules() {
    if (!this.s3Module) {
      this.s3Module = require('@aws-sdk/client-s3') as typeof import('@aws-sdk/client-s3');
    }
    if (!this.presignerModule) {
      this.presignerModule = require('@aws-sdk/s3-request-presigner') as typeof import('@aws-sdk/s3-request-presigner');
    }
    return { s3Module: this.s3Module, presignerModule: this.presignerModule };
  }

  private getS3(): { client: S3Client; bucket: string } {
    const bucket =
      this.configService.get<string>('aws.s3Bucket') ||
      process.env.S3_BUCKET ||
      process.env.AWS_S3_BUCKET ||
      '';
    const region = this.configService.get<string>('aws.region') || process.env.AWS_REGION || 'ap-south-1';
    const endpoint = this.configService.get<string>('S3_ENDPOINT') || process.env.S3_ENDPOINT;
    const accessKeyId = this.configService.get<string>('aws.accessKeyId') || process.env.AWS_ACCESS_KEY_ID;
    const secretAccessKey = this.configService.get<string>('aws.secretAccessKey') || process.env.AWS_SECRET_ACCESS_KEY;

    if (!bucket || !accessKeyId || !secretAccessKey) {
      throw new ServiceUnavailableException('Object storage (S3/MinIO) credentials are not configured.');
    }

    const { s3Module } = this.loadS3Modules();
    if (!this.s3Client) {
      this.s3Client = new s3Module.S3Client({
        region,
        ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
        credentials: { accessKeyId, secretAccessKey },
      });
    }
    return { client: this.s3Client, bucket };
  }

  async generateUploadPresignedUrl(tenantSlug: string, entityType: string, filename: string, mimeType: string) {
    if (!tenantSlug) {
      throw new BadRequestException('Tenant context is required for file upload.');
    }
    const safeEntity = String(entityType || 'documents').replace(/[^a-zA-Z0-9_-]/g, '');
    const safeFile = String(filename || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
    const key = `${tenantSlug}/${safeEntity}/${Date.now()}-${safeFile}`;
    const { client, bucket } = this.getS3();
    const { s3Module, presignerModule } = this.loadS3Modules();
    const cmd = new s3Module.PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: mimeType || 'application/octet-stream',
    });
    const uploadUrl = await presignerModule.getSignedUrl(client, cmd, { expiresIn: 900 });
    return {
      uploadUrl,
      key,
      expiresInSeconds: 900,
    };
  }

  async generateDownloadPresignedUrl(tenantSlug: string, key: string) {
    if (!tenantSlug || !key || key.includes('..') || !key.startsWith(`${tenantSlug}/`)) {
      throw new ForbiddenException('Access denied: file key does not belong to your tenant.');
    }
    const { client, bucket } = this.getS3();
    const { s3Module, presignerModule } = this.loadS3Modules();
    const cmd = new s3Module.GetObjectCommand({ Bucket: bucket, Key: key });
    const downloadUrl = await presignerModule.getSignedUrl(client, cmd, { expiresIn: 900 });
    return {
      downloadUrl,
      expiresInSeconds: 900,
    };
  }
}
