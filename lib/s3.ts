import { PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createS3Client, getBucketConfig } from "./aws-config";

function shouldServeInline(contentType: string): boolean {
  return (
    (contentType.startsWith('image/') && contentType !== 'image/svg+xml') ||
    contentType.startsWith('video/') ||
    contentType.startsWith('audio/')
  );
}

export async function uploadBuffer(fileName: string, buffer: Buffer, contentType: string, isPublic: boolean = false) {
  const s3 = createS3Client();
  const { bucketName, folderPrefix } = getBucketConfig();
  const prefix = isPublic ? 'public/uploads' : 'uploads';
  const cloud_storage_path = `${folderPrefix}${prefix}/${Date.now()}-${fileName}`;

  await s3.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: cloud_storage_path,
      Body: buffer,
      ContentType: contentType,
    })
  );

  return cloud_storage_path;
}

export function getPublicUrl(cloud_storage_path: string) {
  const { bucketName } = getBucketConfig();
  const region = process.env.AWS_REGION ?? 'us-east-1';
  return `https://${bucketName}.s3.${region}.amazonaws.com/${cloud_storage_path.split('/').map(encodeURIComponent).join('/')}`;
}

export async function getSignedFileUrl(cloud_storage_path: string, contentType: string = 'application/pdf', expiresIn: number = 86400) {
  const s3 = createS3Client();
  const { bucketName } = getBucketConfig();
  const disposition = shouldServeInline(contentType) ? 'inline' : 'attachment';
  const cmd = new GetObjectCommand({
    Bucket: bucketName,
    Key: cloud_storage_path,
    ResponseContentDisposition: disposition,
  });
  return getSignedUrl(s3, cmd, { expiresIn });
}

export async function deleteFile(cloud_storage_path: string) {
  const s3 = createS3Client();
  const { bucketName } = getBucketConfig();
  await s3.send(
    new DeleteObjectCommand({
      Bucket: bucketName,
      Key: cloud_storage_path,
    })
  );
}
