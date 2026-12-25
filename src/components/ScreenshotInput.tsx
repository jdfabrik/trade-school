"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ACCEPTED_TYPES,
  MAX_SHOT_BYTES,
  deleteShot,
  saveShot,
} from "@/lib/screenshots";
import { READER_MEGABYTES, warmUp } from "@/lib/chartReader/client";

const MAX_MB = MAX_SHOT_BYTES / 1024 / 1024;

interface Preview {
  id: string;
  url: string;
  name: string;
  bytes: number;
}

function sizeLabel(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.round(bytes / 1024)}KB`
    : `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

/**
 * Picks a chart image, keeps it in this browser, and hands back the key.
 *
 * The preview URL is made from the file the moment it is chosen rather than
 * read back out of storage, which keeps the whole component free of loading
 * states and gives us exactly one URL to revoke.
 */
export default function ScreenshotInput({
  value,
  onChange,
  onFile,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  /** The picture itself, the moment it is chosen and whether or not it can be saved. */
  onFile?: (file: Blob | null) => void;
}) {
  const inputId = useId();
  const noteId = useId();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  // Saving takes a moment; only the picture chosen last may win.
  const latest = useRef(0);

  /* Revoking on every change to `preview` covers replacement and unmount in one
     line. Without it a long journalling session quietly holds every image it
     has ever shown. */
  useEffect(() => {
    if (!preview) return;
    const { url } = preview;
    return () => URL.revokeObjectURL(url);
  }, [preview]);

  const shown = preview && preview.id === value ? preview : null;

  async function take(file: File | undefined | null) {
    if (!file) return;
    const turn = ++latest.current;
    setError(null);
    setBusy(true);
    // The earlier picture goes now, not once this one is saved: if saving
    // fails, it must not stay attached to prices read from this one.
    if (value) {
      void deleteShot(value);
      onChange(null);
    }
    setPreview(null);
    onFile?.(file);
    try {
      const id = await saveShot(file);
      if (turn !== latest.current) {
        void deleteShot(id);
        return;
      }
      setPreview({ id, url: URL.createObjectURL(file), name: file.name, bytes: file.size });
      onChange(id);
    } catch (e) {
      if (turn !== latest.current) return;
      setError(
        e instanceof Error
          ? e.message
          : "That image could not be saved in this browser.",
      );
    } finally {
      if (turn === latest.current) setBusy(false);
    }
  }

  function remove() {
    latest.current += 1;
    if (value) void deleteShot(value);
    onFile?.(null);
    setBusy(false);
    setPreview(null);
    setError(null);
    onChange(null);
  }

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragging) {
            setDragging(true);
            warmUp();
          }
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void take(e.dataTransfer.files?.[0]);
        }}
        className={`rounded-xl border border-dashed p-4 transition-colors ${
          dragging ? "border-accent bg-accent-soft" : "border-border bg-surface-2"
        }`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <input
            id={inputId}
            type="file"
            accept={ACCEPTED_TYPES.join(",")}
            aria-describedby={noteId}
            className="peer sr-only"
            onClick={warmUp}
            onChange={(e) => {
              void take(e.target.files?.[0]);
              /* Let the same file be chosen twice in a row. */
              e.target.value = "";
            }}
          />
          <label
            htmlFor={inputId}
            className="cursor-pointer rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium transition-colors hover:border-accent hover:text-accent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent"
          >
            {shown ? "Choose a different image" : "Choose a chart image"}
          </label>
          <p className="text-sm text-muted" aria-live="polite">
            {busy
              ? "Saving…"
              : `or drag one here, up to ${MAX_MB}MB. Use a screenshot: a photo of a screen often can't be read.`}
          </p>
        </div>

        {shown && (
          <div className="mt-3 flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- a blob URL
                from this browser; there is no server to optimise it. */}
            <img
              src={shown.url}
              alt={`Your chart screenshot, ${shown.name}`}
              className="h-20 w-32 rounded-lg border border-border object-cover"
            />
            <div className="min-w-0 text-sm">
              <p className="truncate font-medium">{shown.name}</p>
              <p className="text-muted">{sizeLabel(shown.bytes)}, saved in this browser.</p>
              <button
                type="button"
                onClick={remove}
                className="mt-1 rounded-md text-sm text-muted underline underline-offset-2 hover:text-fg"
              >
                Remove this image
              </button>
            </div>
          </div>
        )}
      </div>

      {error && (
        <p
          role="status"
          className="mt-2 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-sm text-warn"
        >
          {error} You can log the trade without one — you will just miss the
          checklist item that asks for evidence.
        </p>
      )}

      <p id={noteId} className="mt-2 text-sm text-muted">
        The picture is read and saved in this browser. It is never sent anywhere. Your
        first one takes longer while the reader downloads (about {READER_MEGABYTES} MB, once).
        Clearing your browser data deletes it.
      </p>
    </div>
  );
}
