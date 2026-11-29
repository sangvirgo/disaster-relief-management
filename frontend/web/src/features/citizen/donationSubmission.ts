/** Resume a multi-step declaration without recreating a saved record or resending completed attachments. */
export type PendingDeclaration<T> = {
  key: string;
  secret: string;
  body: Record<string, unknown>;
  driveId: string;
  result?: T;
  files: { file: File; key: string; uploaded: boolean }[];
};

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
