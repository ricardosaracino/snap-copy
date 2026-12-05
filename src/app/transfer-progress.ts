interface ProgressTransfer {
  readonly file: { readonly size: number };
  readonly fraction: number;
  readonly status: 'pending' | 'uploaded' | 'downloaded' | 'failed';
}

export function progressFraction(
  loaded: number,
  total: number | undefined,
  fileSize: number,
): number {
  const size = total && total > 0 ? total : fileSize;
  return size > 0 ? Math.max(0, Math.min(1, loaded / size)) : 0;
}

export function transferProgress(transfers: readonly ProgressTransfer[]): number {

  if (transfers.length === 0) {
    return 0;
  }

  let total = 0;
  let loaded = 0;
  let complete = true;

  for (const transfer of transfers) {
    const weight = Math.max(transfer.file.size, 1);
    total += weight;
    loaded += weight * transfer.fraction;
    complete &&= transfer.status === 'uploaded' || transfer.status === 'downloaded';
  }
  return complete ? 100 : Math.min(99, Math.floor((loaded * 100) / total));
}
