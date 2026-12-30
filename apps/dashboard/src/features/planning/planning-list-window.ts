import {
  type RefObject,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { PlanningModelNode } from './planning-model.js';

export function useListKeyboardWindow({
  root,
  appearances,
  pageSize,
  setPage,
  selected,
  setSelected,
  selectedId,
  onNavigate,
}: {
  root: RefObject<HTMLDivElement | null>;
  appearances: readonly { node: PlanningModelNode; group: { key: string }; index: number }[];
  pageSize: number;
  setPage: (page: number) => void;
  selected: readonly string[];
  setSelected: (ids: string[]) => void;
  selectedId?: string;
  onNavigate?: (index: number) => void;
}) {
  const anchor = useRef<number | null>(null);
  const pending = useRef<number | null>(null);
  const [announcement, announce] = useState('');
  useLayoutEffect(() => {
    const target = pending.current;
    if (target === null) return;
    const entry = appearances[target];
    const group = Array.from(
      root.current?.querySelectorAll<HTMLElement>('[data-keyboard-group]') ?? [],
    ).find((group) => group.dataset.keyboardGroup === entry?.group.key);
    const row = Array.from(group?.querySelectorAll<HTMLElement>('[data-keyboard-item]') ?? []).find(
      (row) => row.dataset.keyboardItem === entry?.node.id,
    );
    if (!row) return;
    pending.current = null;
    row.focus({ preventScroll: true });
    row.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  });
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const key = (request: Event) => {
      const { event, target } = (
        request as CustomEvent<{ event: KeyboardEvent; target: Element | null }>
      ).detail;
      const row = target?.closest<HTMLElement>('[data-keyboard-item]');
      const inInspector = target?.closest('.canvas-chrome-sidebar, .pc-inspector-sheet');
      if (event.key !== 'Escape' && target?.closest('button, a, [role="tab"]') && !inInspector)
        return;
      const groupKey = row?.closest<HTMLElement>('[data-keyboard-group]')?.dataset.keyboardGroup;
      let index = appearances.findIndex(
        (entry) =>
          entry.node.id === (row?.dataset.keyboardItem ?? selectedId) &&
          (groupKey === undefined || entry.group.key === groupKey),
      );
      if (event.key === 'Escape') {
        if (!selected.length) return;
        setSelected([]);
        anchor.current = null;
        announce('Selection cleared');
      } else if (event.key === ' ') {
        if (!row || index < 0) return;
        const id = appearances[index].node.id;
        const ids = selected.includes(id)
          ? selected.filter((value) => value !== id)
          : [...selected, id];
        setSelected(ids);
        anchor.current = index;
        announce(`${ids.length} selected`);
      } else {
        const forward = event.key === 'ArrowDown' || event.key.toLowerCase() === 'j';
        const next =
          index < 0 ? (forward ? 0 : appearances.length - 1) : index + (forward ? 1 : -1);
        if (next < 0 || next >= appearances.length) {
          announce('No item in that direction.');
          request.preventDefault();
          return;
        }
        if (event.shiftKey && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
          if (index < 0) index = next;
          anchor.current ??= index;
          setSelected([
            ...new Set(
              appearances
                .slice(Math.min(anchor.current, next), Math.max(anchor.current, next) + 1)
                .map((entry) => entry.node.id),
            ),
          ]);
        } else anchor.current = null;
        pending.current = next;
        onNavigate?.(appearances[next].index);
        setPage(Math.floor(appearances[next].index / pageSize));
        announce(`${appearances[next].node.id}, ${next + 1} of ${appearances.length}`);
      }
      request.preventDefault();
    };
    element.addEventListener('workspace-row-key', key);
    return () => element.removeEventListener('workspace-row-key', key);
  }, [root, appearances, pageSize, setPage, selected, selectedId, setSelected, onNavigate]);
  return announcement;
}

export {
  browserListPreferences,
  type ListPreferenceAdapter,
  useListPresentation,
  usePlanningCopy,
  usePlanningShortcuts,
} from '../../lib/routing/planning-presentation.js';
export type { PlanningView } from '../../lib/routing/planning-view-codec.js';
export { clearInspector, useInspectorStore } from '../shell/inspector-selection.js';
export {
  LIST_TOOL_SHORTCUTS,
  type RouteTool,
  usePublishRouteTools,
} from '../shell/route-tools.js';
export { takeListStatus } from './planning-list-filter.js';

function listScrollElements(root: RefObject<HTMLDivElement | null>) {
  const list = root.current?.querySelector<HTMLElement>('.pc-list__window');
  const scroller = root.current?.closest<HTMLElement>('.pc-shell__scroll') ?? list;
  return list && scroller ? { list, scroller } : null;
}

/** Height the shell's floating controls take from the top of the page; 0 without them. */
function chromeInset({ list, scroller }: { list: HTMLElement; scroller: HTMLElement }): number {
  if (scroller === list) return 0;
  // Computed as "auto", which is no inset, when the shell reserves nothing.
  return Number.parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;
}

export function useListScrollAnchor(
  root: RefObject<HTMLDivElement | null>,
  presentationKey: string,
  revision: unknown,
) {
  const previous = useRef<{
    key: string;
    id: string;
    group: string;
    top: number;
    scrollTop: number;
  } | null>(null);
  useLayoutEffect(() => {
    const elements = listScrollElements(root);
    if (!elements || !revision) return;
    const { list, scroller } = elements;
    const inset = chromeInset(elements);
    const rows = Array.from(list.querySelectorAll<HTMLElement>('[data-keyboard-item]'));
    let frame: number | null = null;
    const record = () => {
      frame = null;
      const top = scroller.getBoundingClientRect().top;
      // Rows are in vertical document order. Locate the first visible row without
      // measuring the entire mounted page on every scroll.
      let low = 0;
      let high = rows.length;
      const rects = new Map<number, DOMRect>();
      const rect = (index: number) => {
        let value = rects.get(index);
        if (!value) {
          value = rows[index].getBoundingClientRect();
          rects.set(index, value);
        }
        return value;
      };
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (rect(middle).bottom > top + inset + 36) high = middle;
        else low = middle + 1;
      }
      const row = rows[low];
      if (row)
        previous.current = {
          key: presentationKey,
          id: row.dataset.keyboardItem ?? '',
          group: row.closest<HTMLElement>('[data-keyboard-group]')?.dataset.keyboardGroup ?? '',
          top: rect(low).top - top,
          scrollTop: scroller.scrollTop,
        };
    };
    const before = previous.current;
    const row =
      before?.key === presentationKey
        ? rows.find(
            (row) =>
              row.dataset.keyboardItem === before.id &&
              row.closest<HTMLElement>('[data-keyboard-group]')?.dataset.keyboardGroup ===
                before.group,
          )
        : null;
    if (row && before) {
      const offset = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      const next = Math.max(0, scroller.scrollTop + offset - before.top);
      // All geometry reads finish before the restore write. Predict the new
      // anchor position rather than reading layout again after changing scroll.
      previous.current = { ...before, top: offset - (next - scroller.scrollTop), scrollTop: next };
      scroller.scrollTop = next;
    } else record();
    const scroll = () => {
      const saved = previous.current;
      const next = scroller.scrollTop;
      if (saved?.key === presentationKey)
        previous.current = { ...saved, top: saved.top - (next - saved.scrollTop), scrollTop: next };
      if (frame === null) frame = requestAnimationFrame(record);
    };
    scroller.addEventListener('scroll', scroll, { passive: true });
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      scroller.removeEventListener('scroll', scroll);
    };
  }, [root, presentationKey, revision]);
}

export type ListLayout = 'desktop' | 'tablet' | 'phone';

const TABLET_QUERY = '(max-width: 899px)';
const PHONE_QUERY = '(max-width: 599px)';
const NO_LABELS_QUERY = '(max-width: 1199px)';
// The table's minimum widths in list.css, without and with the Labels column.
const TABLE_MIN_WIDTH = 720;
const LABELS_TABLE_MIN_WIDTH = 900;

function listLayout(): ListLayout {
  if (window.matchMedia?.(PHONE_QUERY).matches) return 'phone';
  return window.matchMedia?.(TABLET_QUERY).matches ? 'tablet' : 'desktop';
}

function subscribeListLayout(onChange: () => void) {
  const queries = [TABLET_QUERY, PHONE_QUERY].map((query) => window.matchMedia?.(query));
  for (const query of queries) query?.addEventListener?.('change', onChange);
  return () => {
    for (const query of queries) query?.removeEventListener?.('change', onChange);
  };
}

/** Width of the List's table window, which pinned panels narrow; 0 until it is laid out. */
export function useListWindowWidth(root: RefObject<HTMLDivElement | null>, mounted: boolean) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = root.current?.querySelector<HTMLElement>('.pc-list__window');
    if (!mounted || !element) return;
    // The border box includes any scrollbar, so the layout it picks cannot change this width.
    const measure = () => setWidth(element.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [root, mounted]);
  return width;
}

/**
 * Desktop from a 900px window while the table window fits the table, tablet from 600px, phone
 * below. An unmeasured window (0) follows the viewport alone.
 */
export function useListLayout(windowWidth = 0): ListLayout {
  const viewport = useSyncExternalStore<ListLayout>(
    subscribeListLayout,
    listLayout,
    () => 'desktop',
  );
  if (viewport !== 'desktop' || windowWidth <= 0) return viewport;
  return windowWidth < TABLE_MIN_WIDTH ? 'tablet' : 'desktop';
}

function subscribeListLabels(onChange: () => void) {
  const query = window.matchMedia?.(NO_LABELS_QUERY);
  query?.addEventListener?.('change', onChange);
  return () => query?.removeEventListener?.('change', onChange);
}

/** Whether the desktop List shows Labels: from a 1200px window while the table window fits it. */
export function useListLabelsColumn(windowWidth = 0): boolean {
  const viewport = useSyncExternalStore(
    subscribeListLabels,
    () => !window.matchMedia?.(NO_LABELS_QUERY).matches,
    () => true,
  );
  return viewport && (windowWidth <= 0 || windowWidth >= LABELS_TABLE_MIN_WIDTH);
}

/** Fixed pitches the row window estimates with; rows and groups render at these heights. */
const LIST_PITCH: Readonly<Record<ListLayout, { row: number; group: number; head: number }>> = {
  desktop: { row: 44, group: 44, head: 36 },
  tablet: { row: 53, group: 49, head: 0 },
  phone: { row: 84, group: 46, head: 0 },
};

export function useListRowViewport({
  root,
  groups,
  positions,
  pageStart,
  grouped,
  collapsedGroups,
  selectedId,
  scope,
  layout = 'desktop',
}: {
  root: RefObject<HTMLDivElement | null>;
  groups: readonly { key: string; nodes: readonly PlanningModelNode[] }[];
  positions: ReadonlyMap<string, ReadonlyMap<string, number>>;
  pageStart: number;
  compact: boolean;
  grouped: boolean;
  collapsedGroups: readonly string[];
  selectedId?: string;
  scope: string;
  layout?: ListLayout;
}) {
  const [viewport, setViewport] = useState({ scope, top: 0, height: 560, origin: 0, inset: 0 });
  const previousScope = useRef(scope);
  const [target, setTarget] = useState<number | null>(null);
  const pitch = LIST_PITCH[layout];
  const rowHeight = pitch.row;
  const geometry = useMemo(() => {
    let top = pitch.head;
    return groups.map((group) => {
      const header = grouped ? pitch.group : 0;
      const collapsed = collapsedGroups.includes(group.key);
      const value = { key: group.key, top, body: top + header, nodes: group.nodes, collapsed };
      top += header + (collapsed ? 0 : group.nodes.length * pitch.row);
      return value;
    });
  }, [groups, grouped, collapsedGroups, pitch]);
  const savedTop = viewport.scope === scope ? viewport.top : -viewport.origin;
  let top = savedTop;
  if (target !== null && target >= pageStart) {
    for (const group of geometry) {
      const index = group.nodes.findIndex(
        (node) => (positions.get(group.key)?.get(node.id) ?? 0) - 1 === target,
      );
      if (index < 0) continue;
      const offset = group.body + index * rowHeight;
      const covered = viewport.inset + pitch.head;
      if (offset < top + covered) top = Math.max(-viewport.origin, offset - covered);
      else if (offset + rowHeight > top + viewport.height)
        top = offset + rowHeight - viewport.height;
      break;
    }
  }
  useLayoutEffect(() => {
    const elements = listScrollElements(root);
    if (!elements) return;
    const { list, scroller } = elements;
    const table = list.querySelector('table');
    const header = table?.querySelector('thead');
    if (previousScope.current !== scope) scroller.scrollTop = 0;
    previousScope.current = scope;
    const read = () => {
      const headerInset = header?.querySelector('tr')?.offsetTop ?? 0;
      const inset = chromeInset(elements);
      const origin =
        scroller === list
          ? 0
          : list.getBoundingClientRect().top -
            scroller.getBoundingClientRect().top +
            scroller.scrollTop;
      const next = {
        scope,
        top: scroller.scrollTop - origin,
        height: scroller.clientHeight || 560,
        origin,
        inset,
      };
      const headerOffset =
        scroller === list || !table
          ? 0
          : Math.max(
              0,
              Math.min(
                scroller.getBoundingClientRect().top +
                  inset -
                  table.getBoundingClientRect().top -
                  headerInset,
                table.offsetHeight - 36 - headerInset,
              ),
            );
      if (header) {
        const transform = `translateY(${headerOffset}px)`;
        if (header.style.transform !== transform) header.style.transform = transform;
      }
      setViewport((current) =>
        current.scope === next.scope &&
        current.top === next.top &&
        current.height === next.height &&
        current.origin === next.origin &&
        current.inset === next.inset
          ? current
          : next,
      );
    };
    read();
    const scroll = () => {
      setTarget(null);
      read();
    };
    scroller.addEventListener('scroll', scroll, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    observer?.observe(scroller);
    return () => {
      scroller.removeEventListener('scroll', scroll);
      observer?.disconnect();
    };
  }, [root, scope]);
  useLayoutEffect(() => {
    if (target === null) return;
    const elements = listScrollElements(root);
    if (!elements) return;
    const { list, scroller } = elements;
    const origin =
      scroller === list
        ? 0
        : list.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top +
          scroller.scrollTop;
    scroller.scrollTop = Math.max(0, origin + top);
  }, [root, target, top]);
  const windows = new Map(
    geometry.map((group) => [
      group.key,
      {
        start: Math.max(0, Math.floor((top - group.body) / rowHeight) - 4),
        end: Math.max(
          0,
          Math.min(
            group.nodes.length,
            Math.ceil((top + viewport.height - group.body) / rowHeight) + 4,
          ),
        ),
        rowHeight,
        retainedId: selectedId,
      },
    ]),
  );
  return { windows, reveal: useCallback((index: number) => setTarget(index), []) };
}
