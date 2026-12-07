import { File } from 'expo-file-system';
import { StorageError } from '@core/errors/AppError';
import type { DriveFileIoPort, DriveHttpResponse, DriveHttpTransport } from './GoogleDriveAppDataClient';

export class FetchDriveHttpTransport implements DriveHttpTransport {
  async request(params: {
    url: string;
    method: 'GET' | 'POST' | 'PUT';
    headers?: Record<string, string>;
    body?: string | Uint8Array;
  }): Promise<DriveHttpResponse> {
    const response = await fetch(params.url, {
      method: params.method,
      headers: params.headers,
      body:
        typeof params.body === 'string'
          ? params.body
          : params.body instanceof Uint8Array
            ? (params.body.buffer.slice(
                params.body.byteOffset,
                params.body.byteOffset + params.body.byteLength
              ) as ArrayBuffer)
            : undefined,
    });

    return {
      ok: response.ok,
      status: response.status,
      getHeader(name: string): string | null {
        return response.headers.get(name);
      },
      text: () => response.text(),
      bytes: async () => new Uint8Array(await response.arrayBuffer()),
    };
  }
}

export class ExpoDriveFileIo implements DriveFileIoPort {
  async getFileSize(filePath: string): Promise<number> {
    const f = new File(filePath);
    if (!f.exists) {
      return 0;
    }
    return f.size ?? 0;
  }

  async readSlice(filePath: string, offset: number, length: number): Promise<Uint8Array> {
    const f = new File(filePath);
    if (!f.exists) {
      throw new StorageError(`Encrypted archive missing at ${filePath}`);
    }
    const handle = f.open();
    try {
      handle.offset = offset;
      return handle.readBytes(length);
    } finally {
      handle.close();
    }
  }

  async writeBytesAtomic(destinationPath: string, bytes: Uint8Array): Promise<void> {
    const tmp = new File(`${destinationPath}.dl.tmp`);
    if (tmp.exists) {
      tmp.delete();
    }
    tmp.create({ intermediates: true, overwrite: true });
    tmp.write(bytes);

    const dest = new File(destinationPath);
    if (dest.exists) {
      dest.delete();
    }
    tmp.move(dest);
  }
}
