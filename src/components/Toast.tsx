export interface ToastMessage {
  id: number;
  text: string;
  isError?: boolean;
}

export interface ToastProps {
  toasts: ToastMessage[];
}

export function Toast({ toasts }: ToastProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="toast-container" role="status" aria-live="polite">
      {toasts.map((item) => (
        <div
          key={item.id}
          className={`toast-item${item.isError ? ' is-error' : ''}`}
        >
          <span>{item.text}</span>
        </div>
      ))}
    </div>
  );
}
