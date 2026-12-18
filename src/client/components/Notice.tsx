import React from 'react';

export interface NoticeState {
  type: 'ok' | 'warn' | 'error' | 'info';
  text: string;
}

export function Notice({ notice }: { notice: NoticeState | null }) {
  if (!notice) return null;
  const variant =
    notice.type === 'ok'
      ? 'alert-ok'
      : notice.type === 'warn'
        ? 'alert-warn'
        : notice.type === 'error'
          ? 'alert-error'
          : '';
  return (
    <div role="status" className={`alert ${variant}`}>
      {notice.text}
    </div>
  );
}
