import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Upload } from 'lucide-react';
import { formatBytes } from '../utils/format';

interface CodePaneProps {
  id: string;
  title: string;
  value: string;
  onChange?: (val: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  wrapLines?: boolean;
  toolbar?: ReactNode;
  emptyState?: ReactNode;
  onDropFile?: (filename: string, content: string) => void;
  errorLine?: number | null;
}

const textEncoder = new TextEncoder();

export function CodePane({
  id,
  title,
  value,
  onChange,
  readOnly = false,
  placeholder,
  wrapLines = false,
  toolbar,
  emptyState,
  onDropFile,
  errorLine,
}: CodePaneProps) {
  const gutterRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const meta = useMemo(() => {
    const lines = value ? value.split(/\r\n|\r|\n/).length : 0;
    const bytes = value ? textEncoder.encode(value).length : 0;
    return { lines, bytes };
  }, [value]);

  const lineNumbers = useMemo(() => {
    const count = Math.max(1, meta.lines);
    // Cap rendered gutter lines only for huge outputs to prevent DOM lag
    const safeCount = Math.min(count, 4000);
    return Array.from({ length: safeCount }, (_, i) => i + 1);
  }, [meta.lines]);

  const syncScroll = () => {
    if (gutterRef.current && textareaRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!onDropFile) return;
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!onDropFile) return;
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!onDropFile) return;
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onDropFile(file.name, reader.result);
      }
    };
    reader.readAsText(file);
  };

  const showEmpty = readOnly && !value && emptyState;

  return (
    <section
      aria-label={title}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="neu-panel relative flex flex-col min-w-0 min-h-[380px] lg:min-h-0 flex-1 overflow-hidden"
    >
      {/* Pane header */}
      <div className="h-11 px-3.5 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <label
            htmlFor={id}
            className="text-xs font-semibold whitespace-nowrap"
          >
            {title}
          </label>
          <span aria-hidden="true" className="hidden sm:inline neu-text-dim text-xs">
            ·
          </span>
          <span className="hidden sm:inline text-xs font-mono tabular-nums neu-text-dim truncate">
            {meta.lines} baris · {formatBytes(meta.bytes)}
          </span>
        </div>
        {toolbar && <div className="flex items-center gap-1 shrink-0">{toolbar}</div>}
      </div>

      {/* Body */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {showEmpty ? (
          <div className="flex-1 flex items-center justify-center p-6">{emptyState}</div>
        ) : (
          <>
            {/* Line number gutter */}
            {!wrapLines && (
              <div
                ref={gutterRef}
                aria-hidden="true"
                className="w-11 shrink-0 overflow-hidden select-none neu-inset-sm py-3.5 pr-2.5 text-right font-mono text-[12px] leading-6 tabular-nums neu-text-dim"
              >
                {lineNumbers.map((num) => (
                  <div
                    key={num}
                    className={errorLine === num ? 'font-semibold' : undefined}
                    style={errorLine === num ? { color: 'var(--neu-danger)' } : undefined}
                  >
                    {num}
                  </div>
                ))}
              </div>
            )}

            <textarea
              ref={textareaRef}
              id={id}
              value={value}
              readOnly={readOnly}
              onChange={(e) => onChange?.(e.target.value)}
              onScroll={syncScroll}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              placeholder={placeholder}
              className={`code-editor code-scroll flex-1 w-full h-full resize-none border-0 bg-transparent px-4 py-3.5 text-[13px] leading-6 placeholder:neu-text-dim focus:outline-none ${
                wrapLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre overflow-x-auto'
              }`}
            />
          </>
        )}

        {/* Drag and drop overlay */}
        {isDragging && (
          <div className="dead-screen absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 neu-base border-2 border-dashed border-[var(--neu-accent)]">
            <Upload className="w-6 h-6" aria-hidden="true" />
            <p className="text-sm font-medium">Lepaskan file .lua atau .luau di sini</p>
          </div>
        )}
      </div>
    </section>
  );
}
