import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { config } from "../config/env";

const DOCX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const DOWNLOAD_FILENAME = "tailored_resume.docx";

/** Signed URLs are minted fresh on every request, so they can be short-lived. */
export const DOWNLOAD_URL_TTL_SECONDS = 15 * 60;

let client: S3Client | null = null;
const getClient = (): S3Client => {
    if (!client) {
        client = new S3Client({ region: config.awsRegion! });
    }
    return client;
};

export const resumeKey = (threadId: string) => `resumes/${threadId}/${DOWNLOAD_FILENAME}`;

/** Uploads the generated resume and returns its S3 key (the durable reference to store). */
export const uploadResume = async (threadId: string, body: Buffer): Promise<string> => {
    const key = resumeKey(threadId);
    await getClient().send(new PutObjectCommand({
        Bucket: config.s3Bucket!,
        Key: key,
        Body: body,
        ContentType: DOCX_CONTENT_TYPE,
    }));
    return key;
};

/** Signs a short-lived download URL for a stored resume. Local computation, no S3 call. */
export const getResumeDownloadUrl = (key: string): Promise<string> =>
    getSignedUrl(getClient(), new GetObjectCommand({
        Bucket: config.s3Bucket!,
        Key: key,
        ResponseContentDisposition: `attachment; filename="${DOWNLOAD_FILENAME}"`,
    }), { expiresIn: DOWNLOAD_URL_TTL_SECONDS });

/** True if the object still exists (it may have been removed by a lifecycle rule). */
export const resumeExists = async (key: string): Promise<boolean> => {
    try {
        await getClient().send(new HeadObjectCommand({ Bucket: config.s3Bucket!, Key: key }));
        return true;
    } catch (error) {
        const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
        if (err.name === "NotFound" || err.$metadata?.httpStatusCode === 404) {
            return false;
        }
        throw error;
    }
};
