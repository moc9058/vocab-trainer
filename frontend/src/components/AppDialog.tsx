import { useLayoutEffect, useRef, type ReactNode } from "react";

interface Props {
  label: string;
  onClose?: () => void;
  children: ReactNode;
}

export default function AppDialog({ label, onClose, children }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const opener = document.activeElement;
    const viewport = window.visualViewport;
    const fitViewport = () => {
      if (viewport && viewport.scale === 1) {
        dialog.style.setProperty("--dialog-top", `${viewport.offsetTop}px`);
        dialog.style.setProperty("--dialog-height", `${viewport.height}px`);
      } else {
        dialog.style.removeProperty("--dialog-top");
        dialog.style.removeProperty("--dialog-height");
      }
    };

    fitViewport();
    viewport?.addEventListener("resize", fitViewport);
    viewport?.addEventListener("scroll", fitViewport);
    dialog.showModal();

    return () => {
      viewport?.removeEventListener("resize", fitViewport);
      viewport?.removeEventListener("scroll", fitViewport);
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="app-dialog"
      aria-label={label}
      onCancel={event => {
        event.preventDefault();
        onClose?.();
      }}
      onClick={event => {
        if (event.target === event.currentTarget) onClose?.();
        event.stopPropagation();
      }}
    >
      {children}
    </dialog>
  );
}
