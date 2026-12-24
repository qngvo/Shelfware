import type { CSSProperties, PointerEvent } from 'react';
import { Move } from 'lucide-react';
import type { CellRange } from '@/lib/converter/editTable';

interface TableFrameProps {
  /** Where each column and row starts, and where the last one stops, in pixels of the slide. */
  columns: number[];
  rows: number[];
  /** The free space on the slide to the left of the table and above it. */
  room: { left: number; top: number };
  /** One pixel of the screen. Everything here keeps its size when the slide gets smaller. */
  unit: number;
  /** null: the whole table. */
  range: CellRange | null;
  strip?: 'row' | 'column';
  isTyping: boolean;
  onPickStrip: (e: PointerEvent<HTMLElement>, strip: 'row' | 'column', at: number) => void;
  /** A right-click on a strip: the menu is about this row or column. */
  onAimStrip: (strip: 'row' | 'column', at: number) => void;
  /** The line before the column `col`. */
  onDragColumn: (e: PointerEvent, col: number) => void;
  onFitColumn: (col: number) => void;
  /** The line under the row. */
  onDragRow: (e: PointerEvent, row: number) => void;
  onGrip: (e: PointerEvent) => void;
  onSelectAll: () => void;
}

const BLUE = '#1d4ed8';

/** What a selected table has around and over its cells: the selected block, strips, lines to drag, and the grip. */
export function TableFrame({
  columns,
  rows,
  room,
  unit,
  range,
  strip,
  isTyping,
  onPickStrip,
  onAimStrip,
  onDragColumn,
  onFitColumn,
  onDragRow,
  onGrip,
  onSelectAll,
}: TableFrameProps) {
  const [width, height] = [columns[columns.length - 1], rows[rows.length - 1]];
  // At the edge of the slide these parts move in, or the slide would cut them off
  const out = (distance: number, space: number) => -Math.min(distance * unit, Math.max(0, space));
  const part: CSSProperties = { position: 'absolute', pointerEvents: 'auto' };

  const stripAt = (kind: 'row' | 'column', at: number, isOn: boolean, place: CSSProperties) => (
    <button
      key={`${kind}-${at}`}
      type="button"
      tabIndex={-1}
      data-strip={kind}
      data-at={at}
      aria-label={`Select ${kind} ${at + 1}`}
      title={`Select ${kind}`}
      className="transition-opacity hover:opacity-70 focus:outline-none"
      style={{ ...part, ...place, cursor: 'pointer', borderRadius: 4 * unit, backgroundColor: strip === kind && isOn ? BLUE : '#cbd5e1' }}
      onPointerDown={(e) => onPickStrip(e, kind, at)}
      onContextMenu={() => onAimStrip(kind, at)}
      onClick={(e) => e.stopPropagation()}
    />
  );

  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width, height, zIndex: 9998, pointerEvents: 'none' }}>
      {range && (
        <div
          style={{
            position: 'absolute',
            left: columns[range.left],
            top: rows[range.top],
            width: columns[range.right + 1] - columns[range.left],
            height: rows[range.bottom + 1] - rows[range.top],
            // Half of the line outside, half inside. No border: the browser would make it at least one pixel of the slide wide
            boxShadow: `0 0 0 ${unit}px ${BLUE}, inset 0 0 0 ${unit}px ${BLUE}`,
            backgroundColor: isTyping ? undefined : 'rgba(29, 78, 216, 0.1)',
          }}
        />
      )}
      {columns.slice(0, -1).map((x, col) =>
        stripAt('column', col, Boolean(range && col >= range.left && col <= range.right), {
          left: x + unit,
          width: columns[col + 1] - x - 2 * unit,
          top: out(15, room.top),
          height: 7 * unit,
        })
      )}
      {rows.slice(0, -1).map((y, row) =>
        stripAt('row', row, Boolean(range && row >= range.top && row <= range.bottom), {
          top: y + unit,
          height: rows[row + 1] - y - 2 * unit,
          left: out(15, room.left),
          width: 7 * unit,
        })
      )}
      {columns.slice(1, -1).map((x, i) => (
        <div
          key={`column-line-${i}`}
          data-line={`col-${i + 1}`}
          title="Drag to change the width. Double-click to fit the text"
          className="hover:bg-blue-700/50"
          style={{ ...part, cursor: 'col-resize', left: x - 3 * unit, width: 6 * unit, top: 0, height }}
          onPointerDown={(e) => onDragColumn(e, i + 1)}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onFitColumn(i);
          }}
        />
      ))}
      {rows.slice(1).map((y, row) => (
        <div
          key={`row-line-${row}`}
          data-line={`row-${row}`}
          title="Drag to change the height"
          className="hover:bg-blue-700/50"
          style={{ ...part, cursor: 'row-resize', top: y - 3 * unit, height: 6 * unit, left: 0, width }}
          onPointerDown={(e) => onDragRow(e, row)}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        />
      ))}
      <button
        type="button"
        tabIndex={-1}
        aria-label="Select or move the table"
        title="Click to select the whole table. Drag to move it"
        className="focus:outline-none"
        style={{
          ...part,
          cursor: 'move',
          left: out(30, room.left),
          top: out(30, room.top),
          width: 18 * unit,
          height: 18 * unit,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 4 * unit,
          boxShadow: `inset 0 0 0 ${unit}px ${BLUE}`,
          backgroundColor: range ? '#ffffff' : BLUE,
          color: range ? BLUE : '#ffffff',
        }}
        onPointerDown={onGrip}
        onClick={(e) => {
          e.stopPropagation();
          onSelectAll();
        }}
      >
        <Move style={{ width: 11 * unit, height: 11 * unit }} />
      </button>
    </div>
  );
}
