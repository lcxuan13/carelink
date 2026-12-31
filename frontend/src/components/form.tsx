import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { ApiError } from '../lib/api';
import { showToast } from '../lib/toast';
import { Button } from './ui';

/** errorName：後端的欄位名稱與輸入框不同時使用，例如日期與時間合併成 measuredAt */
type FieldProps = { name: string; label: string; errorName?: string };

const ErrorContext = createContext<Record<string, string>>({});

export const inputClass =
  'mt-1.5 block min-h-12 w-full rounded-xs border border-rule bg-white px-3 py-2 font-normal aria-invalid:border-danger';

function Labelled({ name, label, errorName = name, children }: FieldProps & { children: (aria: object) => ReactNode }) {
  const error = useContext(ErrorContext)[errorName];
  const errorId = useId();
  return (
    <div>
      <label className="block font-semibold">
        {label}
        {children({
          'data-error': errorName,
          'aria-invalid': error ? true : undefined,
          'aria-describedby': error ? errorId : undefined,
        })}
      </label>
      {error && (
        <p id={errorId} className="mt-1 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export const TextField = ({ name, label, errorName, ...props }: FieldProps & InputHTMLAttributes<HTMLInputElement>) => (
  <Labelled name={name} label={label} errorName={errorName}>
    {(aria) => <input name={name} className={inputClass} {...aria} {...props} />}
  </Labelled>
);

export const TextArea = ({ name, label, ...props }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <Labelled name={name} label={label}>
    {(aria) => <textarea name={name} rows={3} className={inputClass} {...aria} {...props} />}
  </Labelled>
);

export type Options = [value: string, label: string][];

export const SelectField = ({
  name,
  label,
  options,
  defaultValue,
  onChange,
}: FieldProps & { options: Options; defaultValue?: string; onChange?: (value: string) => void }) => (
  <Labelled name={name} label={label}>
    {(aria) => (
      <select
        name={name}
        className={inputClass}
        defaultValue={defaultValue}
        onChange={(e) => onChange?.(e.target.value)}
        {...aria}
      >
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    )}
  </Labelled>
);

/** 篩選列用的下拉選單（受控元件） */
export const FilterSelect = ({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Options;
  onChange: (value: string) => void;
}) => (
  <label className="block text-sm font-semibold">
    {label}
    <select className={`${inputClass} text-base`} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  </label>
);

export type Values = Record<string, string> & { all: (name: string) => string[] };

/** 後端要求再確認一次時的說明。勾選後再送出，values.confirm 會是 on */
const confirmTexts: Record<string, { note: string; label: string }> = {
  CONFIRM_ALLERGY: {
    note: '系統只比對文字，不能辨識同類藥品。請先向醫師或藥師確認。',
    label: '已向醫師或藥師確認，仍要新增',
  },
  CONFIRM_OVERLAP: {
    note: '系統不會自動刪除或改期。要改期請先取消，調整後再排；也可以保留，或交代機構處理。',
    label: '已確認，仍要儲存',
  },
  CONFIRM_EARLY: { note: '請確認沒有選錯時間或藥品。', label: '確認要提早登記' },
};

/** 表單送出、錯誤顯示與重複送出保護。驗證以後端為準，錯誤訊息顯示在對應欄位下方 */
export function Form({
  children,
  submitLabel,
  onSubmit,
  danger,
  onCancel,
}: {
  children: ReactNode;
  submitLabel: string;
  onSubmit: (values: Values) => Promise<unknown>;
  danger?: boolean;
  onCancel?: () => void;
}) {
  const [error, setError] = useState<ApiError | null>(null);
  const [isPending, setPending] = useState(false);

  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const values = Object.assign(Object.fromEntries([...data].map(([k, v]) => [k, String(v)])), {
      all: (name: string) => data.getAll(name).map(String),
    }) as Values;
    setPending(true);
    setError(null);
    try {
      await onSubmit(values);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, '系統發生錯誤，請稍後再試。'));
      setPending(false);
      // 警示可能在視窗下方，移動焦點時會一併捲到看得見的位置
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[name=confirm], [aria-invalid=true]')?.focus());
      return;
    }
    setPending(false);
  }

  return (
    <ErrorContext value={error?.fields ?? {}}>
      <form
        onSubmit={handle}
        // 補填後清除該欄位的錯誤；改了其他欄位，先前的確認也不算數
        onInput={(e) => {
          const target = e.target as HTMLInputElement;
          if (!error || target.name === 'confirm') return;
          const { [target.dataset.error ?? '']: _fixed, ...rest } = error.fields ?? {};
          setError(Object.keys(rest).length ? new ApiError(error.status, error.message, rest, error.code) : null);
        }}
        noValidate
        className="space-y-4"
      >
        {children}
        {error?.code.startsWith('CONFIRM_') && (
          <div role="alert" className="space-y-2 rounded-xs border border-danger bg-danger-tint px-4 py-3">
            <p className="font-bold whitespace-pre-line text-danger">{error.message}</p>
            <p className="text-sm">{confirmTexts[error.code]?.note}</p>
            <label className="flex min-h-12 items-center gap-3 font-semibold">
              <input type="checkbox" name="confirm" className="size-6 shrink-0 accent-brand" />
              {confirmTexts[error.code]?.label}
            </label>
          </div>
        )}
        {error && !error.code.startsWith('CONFIRM_') && (
          <p role="alert" className="font-semibold text-danger">
            {error.message}
          </p>
        )}
        <div className="flex flex-wrap gap-3 pt-2">
          <Button type="submit" variant={danger ? 'delete' : 'primary'} disabled={isPending}>
            {isPending ? '處理中…' : submitLabel}
          </Button>
          {onCancel && (
            <Button variant="quiet" onClick={onCancel}>
              取消
            </Button>
          )}
        </div>
      </form>
    </ErrorContext>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto max-h-[92dvh] w-[min(540px,calc(100vw-28px))] overflow-y-auto border border-ink bg-white p-6 text-ink sm:p-8"
    >
      <h2 id={titleId} className="mb-5 text-2xl">
        {title}
      </h2>
      {children}
    </dialog>
  );
}

/** 對話框表單：成功後重新讀取資料、關閉並提示 */
export function FormDialog({
  title,
  submitLabel,
  done,
  onSubmit,
  onClose,
  danger,
  children,
}: {
  title: string;
  submitLabel: string;
  done: string;
  onSubmit: (values: Values) => Promise<unknown>;
  onClose: () => void;
  danger?: boolean;
  children: ReactNode;
}) {
  const client = useQueryClient();
  return (
    <Dialog title={title} onClose={onClose}>
      <Form
        submitLabel={submitLabel}
        danger={danger}
        onCancel={onClose}
        onSubmit={async (values) => {
          await onSubmit(values);
          void client.invalidateQueries({ queryKey: ['data'] });
          showToast(done);
          onClose();
        }}
      >
        {children}
      </Form>
    </Dialog>
  );
}
