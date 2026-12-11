/** Resume a multi-step declaration without recreating a saved record or resending completed attachments. */
export type PendingDeclaration<T> = {
  key: string;
  secret: string;
  body: Record<string, unknown>;
  driveId: string;
  result?: T;
  files: { file: File; key: string; uploaded: boolean }[];
};

export type DonationCapabilityStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function donationCapabilityKey(id: string): string {
  return `reliva.donation-capability.${id}`;
}

/** Store a guest donation capability only when the donor explicitly asks this browser to remember it. */
export function saveDonationCapability(storage: DonationCapabilityStorage, id: string, secret: string): void {
  if (!id || !/^[A-Za-z0-9_-]{43}$/u.test(secret)) throw new Error('Mã quản lý đóng góp không hợp lệ.');
  storage.setItem(donationCapabilityKey(id), secret);
}

/** Read a capability saved on this browser; callers send it only in the authorization header. */
export function readDonationCapability(storage: DonationCapabilityStorage, id: string): string | null {
  const secret = storage.getItem(donationCapabilityKey(id));
  return secret && /^[A-Za-z0-9_-]{43}$/u.test(secret) ? secret : null;
}

export function clearDonationCapability(storage: DonationCapabilityStorage, id: string): void {
  storage.removeItem(donationCapabilityKey(id));
}

export async function resumeDeclaration<T>(command: PendingDeclaration<T>, operations: {
  create: (command: PendingDeclaration<T>) => Promise<T>;
  onCreated: (result: T) => void;
  upload: (result: T, entry: PendingDeclaration<T>['files'][number]) => Promise<void>;
}): Promise<T> {
  if (!command.result) {
    command.result = await operations.create(command);
    operations.onCreated(command.result);
  }
  for (const entry of command.files) {
    if (entry.uploaded) continue;
    await operations.upload(command.result, entry);
    entry.uploaded = true;
  }
  return command.result;
}
