import type { ReactNode } from 'react';

export interface Column<T> {
  label: string;
  cell: (row: T) => ReactNode;
  /** 手機版的排法。title：放在最上面；inline：看內容就懂的短欄位，幾個排成一行；full：獨佔一行、不寫欄名；hide：不顯示。
      沒有指定時欄名在左、內容在右 */
  phone?: 'title' | 'inline' | 'full' | 'hide';
  className?: string;
}
type Columns<T> = (Column<T> | false)[];

const shown = <T,>(columns: Columns<T>) => columns.filter((c) => c !== false);
const isBlank = (content: ReactNode) =>
  content === null || content === undefined || content === false || content === '';

/** 有外框、欄名與格線的資料表。放不下時每一列改成直的小表，欄名在左、內容在右 */
export function Sheet<T>({ columns, label, children }: { columns: Columns<T>; label: string; children: ReactNode }) {
  return (
    <div className="sheet-box">
      <table className="sheet" aria-label={label}>
        <thead>
          <tr>
            {shown(columns).map((c) => (
              <th key={c.label} scope="col" className={c.className}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function SheetRow<T>({ columns, row }: { columns: Columns<T>; row: T }) {
  return (
    <tr>
      {shown(columns).map((c) => {
        const content = c.cell(row);
        return (
          <td
            key={c.label}
            data-label={c.label}
            data-phone={c.phone ?? (c.label === '處理' ? 'full' : undefined)}
            data-blank={isBlank(content) || undefined}
            className={c.className}
          >
            {!isBlank(content) && <div>{content}</div>}
          </td>
        );
      })}
    </tr>
  );
}

/** 橫跨整個表格的一列，用來分段 */
export const SheetBand = ({
  span,
  id,
  isNow,
  children,
}: {
  span: number;
  id?: string;
  isNow?: boolean;
  children: ReactNode;
}) => (
  <tr id={id} className={isNow ? 'sheet-now' : 'sheet-band'}>
    <th colSpan={span} scope="colgroup">
      {children}
    </th>
  </tr>
);

export const DataTable = <T,>({
  columns,
  rows,
  rowKey,
  label,
}: {
  columns: Columns<T>;
  rows: T[];
  rowKey: (row: T) => string;
  label: string;
}) => (
  <Sheet columns={columns} label={label}>
    {rows.map((row) => (
      <SheetRow key={rowKey(row)} columns={columns} row={row} />
    ))}
  </Sheet>
);

/** 一項對一項的資料，例如生日、過敏。isWide 的項目獨佔一列 */
export const Facts = ({ items }: { items: [label: string, value: ReactNode, isWide?: boolean][] }) => (
  <div className="sheet-box">
    <dl className="facts">
      {items.map(([label, value, isWide]) => (
        <div key={label} data-wide={isWide || undefined}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  </div>
);

/** 和紙本表單一樣：左邊是項目，右邊是內容，全部框在同一張裡 */
export const PaperForm = ({ children }: { children: ReactNode }) => <div className="paper">{children}</div>;
export const PaperRow = ({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) => (
  <section>
    <header>
      <h2>{title}</h2>
      {note && <p>{note}</p>}
    </header>
    <div>{children}</div>
  </section>
);
