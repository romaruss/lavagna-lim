import { computed, reactive, ref, shallowRef, watch } from 'vue';
import { defineStore } from 'pinia';
import {
  createDefaultWhiteboardSettings,
  createId,
  createInstrument,
  createPage,
  DEFAULT_BACKGROUND,
} from './constants';
import {
  cloneObjectsWithNewIds,
  eraseObjectAt,
  getObjectsBounds,
  rotateObject,
} from './geometry';
import type {
  BoardObject,
  GeometryInstrument,
  GeometryInstrumentKind,
  PageBackground,
  TextFont,
  TextObject,
  ToolId,
  WhiteboardDocument,
  WhiteboardPage,
  WhiteboardSettings,
} from './types';

interface HistorySnapshot {
  pages: WhiteboardPage[];
  activePageId: string;
}

const MAX_HISTORY = 80;

export const useWhiteboardStore = defineStore('whiteboard', () => {
  const firstPage = createPage();
  const pages = ref<WhiteboardPage[]>([firstPage]);
  const activePageId = ref(firstPage.id);
  const selectedIds = ref<string[]>([]);
  const activeTool = ref<ToolId>('pen');
  const clipboard = ref<BoardObject[]>([]);
  const undoStack = shallowRef<HistorySnapshot[]>([]);
  const redoStack = shallowRef<HistorySnapshot[]>([]);
  const exportDirty = ref(false);
  const hoveredInstrumentId = ref<string | null>(null);
  const selectedInstrumentId = ref<string | null>(null);

  const settings = reactive<WhiteboardSettings>(createDefaultWhiteboardSettings());

  const activePage = computed<WhiteboardPage>(() => {
    const found = pages.value.find((page) => page.id === activePageId.value) ?? pages.value[0];
    if (found) return found;
    return { id: 'fallback', background: { ...DEFAULT_BACKGROUND }, objects: [], instruments: [] };
  });

  const instruments = computed<GeometryInstrument[]>(
    () => activePage.value.instruments ?? [],
  );
  const selectedInstrument = computed<GeometryInstrument | null>(
    () => instruments.value.find((item) => item.id === selectedInstrumentId.value) ?? null,
  );
  const rulerVisible = computed(() => instruments.value.some((item) => item.kind === 'ruler'));

  const activePageIndex = computed(() =>
    pages.value.findIndex((page) => page.id === activePage.value.id),
  );

  const selectedObjects = computed(() =>
    activePage.value.objects.filter((object) => selectedIds.value.includes(object.id)),
  );

  const selectedBounds = computed(() => getObjectsBounds(selectedObjects.value));
  const canUndo = computed(() => undoStack.value.length > 0);
  const canRedo = computed(() => redoStack.value.length > 0);
  const hasContent = computed(
    () => pages.value.some((page) => page.objects.length > 0 || page.background.image),
  );

  function snapshot(): HistorySnapshot {
    return { pages: pages.value, activePageId: activePageId.value };
  }

  function pushHistory(): void {
    undoStack.value = [...undoStack.value, snapshot()].slice(-MAX_HISTORY);
    redoStack.value = [];
  }

  function markDirty(): void {
    exportDirty.value = true;
  }

  function replacePage(nextPage: WhiteboardPage): void {
    pages.value = pages.value.map((page) => (page.id === nextPage.id ? nextPage : page));
    markDirty();
  }

  function replaceActiveObjects(objects: BoardObject[]): boolean {
    const page = activePage.value;
    if (
      objects.length === page.objects.length &&
      objects.every((object, index) => object === page.objects[index])
    ) {
      return false;
    }
    replacePage({ ...page, objects });
    return true;
  }

  function setActiveTool(tool: ToolId): void {
    activeTool.value = tool;
    if (tool !== 'select' && tool !== 'text') selectedIds.value = [];
    if (
      tool === 'ruler' ||
      tool === 'setsquare' ||
      tool === 'protractor' ||
      tool === 'compass'
    ) {
      const match = [...instruments.value].reverse().find((item) => item.kind === tool);
      if (match) selectedInstrumentId.value = match.id;
    }
  }

  function setSelectedIds(ids: string[]): void {
    selectedIds.value = [...new Set(ids)];
  }

  function clearSelection(): void {
    selectedIds.value = [];
  }

  function selectObjects(ids: string[]): void {
    setSelectedIds(ids);
  }

  function addInstrument(kind: GeometryInstrumentKind, x?: number, y?: number): GeometryInstrument {
    pushHistory();
    const page = activePage.value;
    const count = (page.instruments ?? []).length;
    const offset = (count % 6) * 36;
    const instrument = createInstrument(
      kind,
      x ?? -140 + offset,
      y ?? -80 + offset,
    );
    replacePage({
      ...page,
      instruments: [...(page.instruments ?? []), instrument],
    });
    activeTool.value = kind;
    selectedIds.value = [];
    selectedInstrumentId.value = instrument.id;
    return instrument;
  }

  function selectInstrument(id: string | null): void {
    selectedInstrumentId.value = id;
  }

  function updateInstrument(
    id: string,
    patch: Partial<GeometryInstrument>,
    withHistory = false,
  ): void {
    const page = activePage.value;
    const current = (page.instruments ?? []).find((item) => item.id === id);
    if (!current) return;
    if (withHistory) pushHistory();
    replacePage({
      ...page,
      instruments: (page.instruments ?? []).map((item) =>
        item.id === id ? { ...item, ...patch, id: item.id, kind: item.kind } : item,
      ),
    });
  }

  function removeInstrument(id: string): void {
    const page = activePage.value;
    if (!(page.instruments ?? []).some((item) => item.id === id)) return;
    pushHistory();
    replacePage({
      ...page,
      instruments: (page.instruments ?? []).filter((item) => item.id !== id),
    });
    if (hoveredInstrumentId.value === id) hoveredInstrumentId.value = null;
    if (selectedInstrumentId.value === id) selectedInstrumentId.value = null;
  }

  function setHoveredInstrument(id: string | null): void {
    hoveredInstrumentId.value = id;
  }

  function addObject(object: BoardObject, withHistory = true): void {
    if (withHistory) pushHistory();
    const page = activePage.value;
    replacePage({ ...page, objects: [...page.objects, object] });
  }

  function addObjects(objects: BoardObject[], withHistory = true): void {
    if (!objects.length) return;
    if (withHistory) pushHistory();
    const page = activePage.value;
    replacePage({ ...page, objects: [...page.objects, ...objects] });
    setSelectedIds(objects.map((object) => object.id));
  }

  function putObject(object: BoardObject, withHistory = true): void {
    if (withHistory) pushHistory();
    const page = activePage.value;
    const exists = page.objects.some((item) => item.id === object.id);
    const objects = exists
      ? page.objects.map((item) => (item.id === object.id ? object : item))
      : [...page.objects, object];
    replacePage({ ...page, objects });
  }

  function applyObjectUpdates(updates: BoardObject[]): void {
    if (!updates.length) return;
    const updateMap = new Map(updates.map((object) => [object.id, object]));
    const objects = activePage.value.objects.map((object) => updateMap.get(object.id) ?? object);
    replaceActiveObjects(objects);
  }

  function removeObject(id: string, withHistory = true): void {
    if (withHistory) pushHistory();
    const page = activePage.value;
    replacePage({
      ...page,
      objects: page.objects.filter((object) => object.id !== id),
    });
  }

  function deleteSelection(): void {
    if (!selectedIds.value.length) return;
    pushHistory();
    const ids = new Set(selectedIds.value);
    const page = activePage.value;
    replacePage({
      ...page,
      objects: page.objects.filter((object) => !ids.has(object.id)),
    });
    selectedIds.value = [];
  }

  function copySelection(): void {
    if (!selectedObjects.value.length) return;
    clipboard.value = [...selectedObjects.value];
  }

  function pasteClipboard(offset = 24): void {
    if (!clipboard.value.length) return;
    pushHistory();
    const page = activePage.value;
    const pasted = cloneObjectsWithNewIds(clipboard.value, offset, offset);
    replacePage({ ...page, objects: [...page.objects, ...pasted] });
    selectedIds.value = pasted.map((object) => object.id);
    clipboard.value = pasted;
  }

  function duplicateSelection(): void {
    if (!selectedObjects.value.length) return;
    pushHistory();
    const page = activePage.value;
    const copies = cloneObjectsWithNewIds(selectedObjects.value, 24, 24);
    replacePage({ ...page, objects: [...page.objects, ...copies] });
    selectedIds.value = copies.map((object) => object.id);
  }

  function clearActivePage(): void {
    if (!activePage.value.objects.length) return;
    pushHistory();
    const page = activePage.value;
    replacePage({ ...page, objects: [] });
    selectedIds.value = [];
  }

  function straightenSelectedStrokes(): boolean {
    const strokes = selectedObjects.value.filter(
      (object): object is Extract<BoardObject, { type: 'stroke' }> =>
        object.type === 'stroke',
    );
    if (!strokes.length) return false;
    const points = strokes.flatMap((stroke) => stroke.points);
    if (points.length < 3) return false;
    const bounds = getObjectsBounds(strokes);
    if (!bounds) return false;
    const center = {
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
    };
    let sumX = 0;
    let sumY = 0;
    for (const point of points) {
      sumX += point.x - center.x;
      sumY += point.y - center.y;
    }
    const meanX = sumX / points.length;
    const meanY = sumY / points.length;
    let covXX = 0;
    let covYY = 0;
    let covXY = 0;
    for (const point of points) {
      const dx = point.x - center.x - meanX;
      const dy = point.y - center.y - meanY;
      covXX += dx * dx;
      covYY += dy * dy;
      covXY += dx * dy;
    }
    if (covXX - covYY === 0 && covXY === 0) return false;
    let angle = 0.5 * Math.atan2(2 * covXY, covXX - covYY);
    if (angle > Math.PI / 2) angle -= Math.PI;
    if (angle < -Math.PI / 2) angle += Math.PI;
    if (Math.abs(angle) > Math.PI / 3) {
      angle = angle > 0 ? angle - Math.PI : angle + Math.PI;
    }
    if (Math.abs(angle) < 0.004) return false;
    pushHistory();
    const rotation = -angle;
    const ids = new Set(strokes.map((stroke) => stroke.id));
    const next = activePage.value.objects.map((object) =>
      ids.has(object.id) ? rotateObject(object, center, rotation) : object,
    );
    replaceActiveObjects(next);
    return true;
  }

  function replaceSelectedWithText(
    text: string,
    options?: { fontFamily?: TextFont; ids?: string[]; color?: string },
  ): boolean {
    const value = text.trim();
    if (!value) return false;
    const selected = options?.ids
      ? activePage.value.objects.filter((object) => options.ids?.includes(object.id))
      : selectedObjects.value;
    const bounds = getObjectsBounds(selected);
    if (!bounds) return false;
    pushHistory();
    const object: TextObject = {
      id: createId('text'),
      type: 'text',
      x: bounds.x,
      y: bounds.y,
      text: value,
      color: options?.color ?? settings.textColor,
      fontSize: Math.max(
        settings.textSize,
        Math.min(160, Math.round(bounds.height > 0 ? bounds.height : settings.textSize)),
      ),
      fontFamily: options?.fontFamily ?? settings.textFont,
      rotation: 0,
    };
    const ids = new Set(selected.map((item) => item.id));
    const page = activePage.value;
    replacePage({
      ...page,
      objects: [...page.objects.filter((item) => !ids.has(item.id)), object],
    });
    selectedIds.value = [object.id];
    activeTool.value = 'select';
    return true;
  }

  function eraseAt(
    point: { x: number; y: number },
    radius: number,
    withHistory = false,
  ): boolean {
    const page = activePage.value;
    const next: BoardObject[] = [];
    let changed = false;
    for (const object of page.objects) {
      const result = eraseObjectAt(object, point, radius);
      if (result === null) {
        next.push(object);
      } else {
        changed = true;
        next.push(...result);
      }
    }
    if (changed) {
      if (withHistory) pushHistory();
      replaceActiveObjects(next);
    }
    return changed;
  }

  function updateBackground(patch: Partial<PageBackground>, withHistory = true): void {
    const page = activePage.value;
    if (withHistory) pushHistory();
    replacePage({
      ...page,
      background: { ...page.background, ...patch },
    });
  }

  function setActivePage(id: string): void {
    if (id === activePageId.value) return;
    if (!pages.value.some((page) => page.id === id)) return;
    activePageId.value = id;
    selectedIds.value = [];
  }

  function addPage(): void {
    pushHistory();
    const source = activePage.value;
    const nextPage = createPage({ ...source.background });
    const index = pages.value.findIndex((page) => page.id === source.id);
    const nextPages = [...pages.value];
    nextPages.splice(index + 1, 0, nextPage);
    pages.value = nextPages;
    activePageId.value = nextPage.id;
    selectedIds.value = [];
    markDirty();
  }

  function duplicatePage(): void {
    pushHistory();
    const source = activePage.value;
    const nextPage: WhiteboardPage = {
      id: createId('page'),
      background: { ...source.background },
      objects: cloneObjectsWithNewIds(source.objects),
    };
    const index = pages.value.findIndex((page) => page.id === source.id);
    const nextPages = [...pages.value];
    nextPages.splice(index + 1, 0, nextPage);
    pages.value = nextPages;
    activePageId.value = nextPage.id;
    selectedIds.value = [];
    markDirty();
  }

  function deletePage(id = activePageId.value): void {
    if (!pages.value.some((page) => page.id === id)) return;
    pushHistory();
    const index = pages.value.findIndex((page) => page.id === id);
    if (pages.value.length === 1) {
      const replacement = createPage();
      pages.value = [replacement];
      activePageId.value = replacement.id;
    } else {
      const nextPages = pages.value.filter((page) => page.id !== id);
      pages.value = nextPages;
      if (activePageId.value === id) {
        const nextIndex = Math.max(0, Math.min(nextPages.length - 1, index - 1));
        activePageId.value = nextPages[nextIndex].id;
      }
    }
    selectedIds.value = [];
    markDirty();
  }

  function appendPages(imported: WhiteboardPage[]): void {
    if (!imported.length) return;
    pushHistory();
    pages.value = [...pages.value, ...imported];
    activePageId.value = imported[0].id;
    selectedIds.value = [];
    markDirty();
  }

  function undo(): void {
    if (!undoStack.value.length) return;
    const previous = undoStack.value[undoStack.value.length - 1];
    redoStack.value = [...redoStack.value, snapshot()];
    undoStack.value = undoStack.value.slice(0, -1);
    pages.value = previous.pages;
    activePageId.value = previous.activePageId;
    selectedIds.value = [];
    markDirty();
  }

  function redo(): void {
    if (!redoStack.value.length) return;
    const next = redoStack.value[redoStack.value.length - 1];
    undoStack.value = [...undoStack.value, snapshot()];
    redoStack.value = redoStack.value.slice(0, -1);
    pages.value = next.pages;
    activePageId.value = next.activePageId;
    selectedIds.value = [];
    markDirty();
  }

  function hydrate(document: WhiteboardDocument): void {
    pages.value = document.pages;
    activePageId.value = document.activePageId;
    selectedIds.value = [];
    activeTool.value = 'pen';
    clipboard.value = [];
    undoStack.value = [];
    redoStack.value = [];
    exportDirty.value = false;
    hoveredInstrumentId.value = null;
  }

  function markExported(): void {
    exportDirty.value = false;
  }

  function updateSettings(patch: Partial<WhiteboardSettings>): void {
    Object.assign(settings, patch);
  }

  watch(activePageId, () => {
    selectedInstrumentId.value = null;
  });

  return {
    pages,
    activePageId,
    activePage,
    activePageIndex,
    selectedIds,
    selectedObjects,
    selectedBounds,
    activeTool,
    settings,
    clipboard,
    canUndo,
    canRedo,
    hasContent,
    exportDirty,
    instruments,
    selectedInstrument,
    selectedInstrumentId,
    rulerVisible,
    hoveredInstrumentId,
    pushHistory,
    setActiveTool,
    setSelectedIds,
    clearSelection,
    selectObjects,
    addInstrument,
    selectInstrument,
    updateInstrument,
    removeInstrument,
    setHoveredInstrument,
    addObject,
    addObjects,
    putObject,
    applyObjectUpdates,
    removeObject,
    deleteSelection,
    copySelection,
    pasteClipboard,
    duplicateSelection,
    clearActivePage,
    straightenSelectedStrokes,
    replaceSelectedWithText,
    eraseAt,
    updateBackground,
    setActivePage,
    addPage,
    duplicatePage,
    deletePage,
    appendPages,
    undo,
    redo,
    hydrate,
    markExported,
    updateSettings,
  };
});
