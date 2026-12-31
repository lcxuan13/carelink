import { useState } from 'react';
import { Form, TextField } from '../components/form';
import { Button, Card, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import { showToast } from '../lib/toast';
import type { Answer } from '../types';

const suggestions = ['怎麼申請長照？', '誰可以申請？', '什麼是喘息服務？', '有哪些長照服務？'];

const Reply = ({ answer }: { answer: Answer }) => (
  <Card
    className={`min-w-0 flex-1 border bg-white px-5 py-4 ${answer.kind === 'urgent' ? 'border-danger !bg-danger-tint' : 'border-rule'}`}
  >
    {answer.steps && (
      <ol className="mb-3 list-decimal space-y-1 pl-6">
        {answer.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
    )}
    {answer.paragraphs.map((p) => (
      <p key={p} className="mb-2">
        {p}
      </p>
    ))}
    {answer.kind === 'urgent' && (
      <a href="tel:119" className="text-xl font-bold text-danger underline">
        撥打 119
      </a>
    )}
    {answer.source && (
      <p className="text-sm text-soft">
        來源：
        <a className="text-brand underline" href={answer.source.url} target="_blank" rel="noopener noreferrer">
          {answer.source.name}
        </a>
        ，{answer.source.verifiedAt} 查證
      </p>
    )}
  </Card>
);

export function Assistant() {
  const [history, setHistory] = useState<{ question: string; answer: Answer }[]>([]);
  const ask = async (question: string) => {
    const answer = await api<Answer>('/assistant', 'POST', { question });
    setHistory((h) => [...h, { question, answer }]);
  };
  return (
    <>
      <PageHeader title="助理" note="依整理好的知識庫回答長照制度問題，不是生成式 AI，也不提供診斷或用藥建議" />
      <div className="mb-6 max-w-3xl space-y-4" aria-live="polite">
        {history.map(({ question, answer }, i) => (
          <div key={i} className="space-y-3">
            <p className="ml-auto w-fit max-w-[85%] bg-brand-tint px-4 py-3 break-words">{question}</p>
            <Reply answer={answer} />
          </div>
        ))}
      </div>
      <Card title="想問什麼？" className="max-w-3xl">
        <div className="mb-4 flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <Button key={s} onClick={() => ask(s).catch((err: Error) => showToast(err.message, true))}>
              {s}
            </Button>
          ))}
        </div>
        <Form key={history.length} submitLabel="送出" onSubmit={({ question = '' }) => ask(question)}>
          <TextField name="question" label="你的問題" maxLength={200} autoComplete="off" />
        </Form>
      </Card>
    </>
  );
}
