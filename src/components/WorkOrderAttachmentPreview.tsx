import { useEffect, useState } from "react";
import {
  getWorkOrderAttachmentBlob,
  openWorkOrderAttachment,
  type WorkOrderAttachment,
} from "../lib/api/maintenanceService";

type Props = {
  taskId: string;
  attachment: Pick<WorkOrderAttachment, "id" | "name" | "storageName" | "contentType">;
};

const isImageAttachment = (attachment: Pick<WorkOrderAttachment, "name" | "contentType">) =>
  /^(image\/(jpeg|png|webp|gif))$/i.test(attachment.contentType ?? "") ||
  /\.(jpe?g|png|webp|gif)$/i.test(attachment.name);

export default function WorkOrderAttachmentPreview({
  taskId,
  attachment,
}: Props) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const isImage = isImageAttachment(attachment);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    // Clear the previous attachment preview before loading the next file.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreviewUrl(null);
    setLoadError("");
    if (!attachment.storageName || !isImage) return;

    void getWorkOrderAttachmentBlob(taskId, attachment.id)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (cancelled) URL.revokeObjectURL(objectUrl);
        else setPreviewUrl(objectUrl);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : "Could not load attachment.");
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.contentType, attachment.id, attachment.name, attachment.storageName, isImage, taskId]);

  if (!attachment.storageName) {
    return <span className="text-amber-800">{attachment.name} - filename only; the file must be uploaded again to view it.</span>;
  }

  if (isImage) {
    if (loadError) return <span className="text-red-700" role="alert">{loadError}</span>;
    return previewUrl ? (
      <a
        href={previewUrl}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] p-1.5 text-xs text-[var(--color-brand-primary)] underline"
        aria-label={`Open image ${attachment.name}`}
      >
        <img src={previewUrl} alt={attachment.name} loading="lazy" className="size-16 rounded-md object-cover" />
        <span className="max-w-48 break-all">{attachment.name}</span>
      </a>
    ) : (
      <span className="inline-flex size-16 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] text-xs text-[var(--color-text-secondary)]" role="status">
        Loading photo...
      </span>
    );
  }

  return (
    <button
      type="button"
      className="text-[var(--color-brand-primary)] underline"
      onClick={() => void openWorkOrderAttachment(taskId, attachment).catch((error: unknown) => {
        setLoadError(error instanceof Error ? error.message : "Could not open attachment.");
      })}
    >
      {loadError || `Open ${attachment.name}`}
    </button>
  );
}
