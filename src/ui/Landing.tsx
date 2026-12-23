import { useRef, useState } from 'react';
import { Icon } from './bits';

interface Props {
  busy: boolean;
  error: string | null;
  onFile: (file: File) => void;
  onText: (text: string) => void;
  onSample: () => void;
}

const BEFORE_AFTER = [
  ['“ harbour ”', 'Harbour', 'Spaces and spelling'],
  ['“07/03/2025”', '2025-03-07', 'One date format'],
  ['“$1,240.00”', '1240', 'Real numbers'],
  ['“n/a”', 'blank', 'Honest gaps'],
];

export function Landing({ busy, error, onFile, onText, onSample }: Props) {
  const [over, setOver] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);

  return (
    <main className="landing">
      <div className="landing-head">
        <h1>Drop in a CSV. Get clean data and charts.</h1>
        <p>Everything happens in this browser tab. Your file is never uploaded.</p>
      </div>

      <div
        className={`dropzone${over ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer.files[0];
          if (file) onFile(file);
        }}
      >
        <Icon name="upload" />
        <p className="dropzone-title">{busy ? 'Reading your file…' : 'Drop a CSV or TSV file here'}</p>
        <div className="row center">
          <button type="button" className="button primary" disabled={busy} onClick={() => input.current?.click()}>
            Choose a file
          </button>
          <button type="button" className="button" disabled={busy} onClick={onSample}>
            Try the sample
          </button>
          <button type="button" className="button quiet" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>
            Paste text
          </button>
        </div>
        <input
          ref={input}
          type="file"
          className="sr-only"
          tabIndex={-1}
          aria-label="CSV file"
          accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFile(file);
            e.target.value = '';
          }}
        />
      </div>

      {error && (
        <p className="error" role="alert">
          <Icon name="alert" /> {error}
        </p>
      )}

      {pasting && (
        <form
          className="paste"
          onSubmit={(e) => {
            e.preventDefault();
            onText(text);
          }}
        >
          <label htmlFor="paste">Paste rows with a header line. Cells copied from a spreadsheet work too.</label>
          <textarea id="paste" rows={7} value={text} spellCheck={false} placeholder={'city,sales\nHarbour,120\nOld Town,90'} onChange={(e) => setText(e.target.value)} />
          <button className="button primary" disabled={!text.trim()}>
            Use this data
          </button>
        </form>
      )}

      <ul className="before-after" aria-label="What cleaning does">
        {BEFORE_AFTER.map(([before, after, what]) => (
          <li key={what}>
            <span className="muted">{what}</span>
            <s>{before}</s>
            <strong>{after}</strong>
          </li>
        ))}
      </ul>
    </main>
  );
}
