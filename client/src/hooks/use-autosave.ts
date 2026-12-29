import { useRef, useCallback, useEffect, useState } from "react";
import { apiRequest } from "@/lib/queryClient";

interface DirtyDelta {
  goalTemplateId: number;
  period: string;
  value: string;
}

interface AutosaveBackup {
  dirtyResults: Record<string, Record<string, string>>;
  dirtyNotes: string | null;
  notesDirty: boolean;
  updatedAt: string;
}

type SaveStatus = "idle" | "unsaved" | "saving" | "saved" | "error";

interface UseAutosaveOptions {
  objectiveId: number;
  enabled: boolean;
  apiPrefix?: string;
  cycleKey?: string;
  /** Campo das observações: o RAG tem as suas. */
  notesField?: "notes" | "ragNotes";
}

const DEBOUNCE_MS = 900;
const MAX_WAIT_MS = 10000;
const RETRY_DELAYS = [2000, 5000, 10000, 20000];
const BACKUP_KEY_PREFIX = "draftObjective:";

function getBackupKey(objectiveId: number, cycleKey = "RDQA_2025") {
  return `${BACKUP_KEY_PREFIX}${objectiveId}:${cycleKey}`;
}

export function loadBackup(objectiveId: number, cycleKey = "RDQA_2025"): AutosaveBackup | null {
  try {
    const raw = localStorage.getItem(getBackupKey(objectiveId, cycleKey));
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function clearBackup(objectiveId: number, cycleKey = "RDQA_2025") {
  localStorage.removeItem(getBackupKey(objectiveId, cycleKey));
}

export function useAutosave({ objectiveId, enabled, apiPrefix = "/api", cycleKey = "RDQA_2025", notesField = "notes" }: UseAutosaveOptions) {
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");

  const dirtyResultsRef = useRef<Record<string, Record<string, string>>>({});
  const dirtyNotesRef = useRef<{ value: string | null; dirty: boolean }>({ value: null, dirty: false });
  const isSavingRef = useRef(false);
  const saveQueuedRef = useRef(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maxWaitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const objectiveIdRef = useRef(objectiveId);

  useEffect(() => {
    mountedRef.current = true;

    if (objectiveIdRef.current !== objectiveId) {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (maxWaitTimerRef.current) clearTimeout(maxWaitTimerRef.current);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      debounceTimerRef.current = null;
      maxWaitTimerRef.current = null;
      retryTimerRef.current = null;

      dirtyResultsRef.current = {};
      dirtyNotesRef.current = { value: null, dirty: false };
      isSavingRef.current = false;
      saveQueuedRef.current = false;
      retryCountRef.current = 0;
      objectiveIdRef.current = objectiveId;
      setSaveStatus("idle");
    }

    return () => {
      mountedRef.current = false;
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (maxWaitTimerRef.current) clearTimeout(maxWaitTimerRef.current);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [objectiveId]);

  const hasDirtyData = useCallback(() => {
    const hasResults = Object.keys(dirtyResultsRef.current).length > 0;
    const hasNotes = dirtyNotesRef.current.dirty;
    return hasResults || hasNotes;
  }, []);

  const saveToLocalBackup = useCallback(() => {
    if (!hasDirtyData()) return;
    try {
      const backup: AutosaveBackup = {
        dirtyResults: dirtyResultsRef.current,
        dirtyNotes: dirtyNotesRef.current.value,
        notesDirty: dirtyNotesRef.current.dirty,
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(getBackupKey(objectiveId, cycleKey), JSON.stringify(backup));
    } catch {}
  }, [objectiveId, cycleKey, hasDirtyData]);

  const doSave = useCallback(async () => {
    if (!enabled || !hasDirtyData()) {
      if (mountedRef.current) setSaveStatus("idle");
      return;
    }

    if (isSavingRef.current) {
      saveQueuedRef.current = true;
      return;
    }

    isSavingRef.current = true;
    if (mountedRef.current) setSaveStatus("saving");

    const resultsSnapshot = { ...dirtyResultsRef.current };
    const notesSnapshot = { ...dirtyNotesRef.current };

    dirtyResultsRef.current = {};
    dirtyNotesRef.current = { value: null, dirty: false };

    const updates = Object.entries(resultsSnapshot).map(([templateId, periods]) => ({
      goalTemplateId: parseInt(templateId, 10),
      results: periods,
    }));

    const payload: any = { updates };
    if (notesSnapshot.dirty) {
      payload[notesField] = notesSnapshot.value;
    }

    try {
      await apiRequest("PUT", `${apiPrefix}/objectives/${objectiveId}/goals`, payload);
      retryCountRef.current = 0;

      if (mountedRef.current) {
        if (hasDirtyData()) {
          saveToLocalBackup();
          setSaveStatus("unsaved");
        } else {
          clearBackup(objectiveId, cycleKey);
          setSaveStatus("saved");
          setTimeout(() => {
            if (mountedRef.current && !hasDirtyData()) setSaveStatus("idle");
          }, 3000);
        }
      }
    } catch {
      Object.entries(resultsSnapshot).forEach(([templateId, periods]) => {
        dirtyResultsRef.current[templateId] = {
          ...periods,
          ...dirtyResultsRef.current[templateId],
        };
      });
      if (notesSnapshot.dirty && !dirtyNotesRef.current.dirty) {
        dirtyNotesRef.current = notesSnapshot;
      }

      saveToLocalBackup();

      if (mountedRef.current) setSaveStatus("error");

      const delay = RETRY_DELAYS[Math.min(retryCountRef.current, RETRY_DELAYS.length - 1)];
      retryCountRef.current++;
      retryTimerRef.current = setTimeout(() => {
        if (mountedRef.current) doSave();
      }, delay);
    } finally {
      isSavingRef.current = false;
      if (saveQueuedRef.current) {
        saveQueuedRef.current = false;
        setTimeout(() => {
          if (mountedRef.current) doSave();
        }, 50);
      }
    }
  }, [objectiveId, enabled, apiPrefix, cycleKey, notesField, hasDirtyData, saveToLocalBackup]);

  const scheduleFlush = useCallback(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(() => {
      if (maxWaitTimerRef.current) {
        clearTimeout(maxWaitTimerRef.current);
        maxWaitTimerRef.current = null;
      }
      doSave();
    }, DEBOUNCE_MS);

    if (!maxWaitTimerRef.current) {
      maxWaitTimerRef.current = setTimeout(() => {
        maxWaitTimerRef.current = null;
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
        doSave();
      }, MAX_WAIT_MS);
    }
  }, [doSave]);

  const markResultDirty = useCallback(
    (templateId: number, period: string, value: string) => {
      if (!enabled) return;
      const key = templateId.toString();
      dirtyResultsRef.current[key] = {
        ...dirtyResultsRef.current[key],
        [period]: value,
      };
      setSaveStatus("unsaved");
      saveToLocalBackup();
      scheduleFlush();
    },
    [enabled, scheduleFlush, saveToLocalBackup]
  );

  const markNotesDirty = useCallback(
    (value: string) => {
      if (!enabled) return;
      dirtyNotesRef.current = { value: value || null, dirty: true };
      setSaveStatus("unsaved");
      saveToLocalBackup();
      scheduleFlush();
    },
    [enabled, scheduleFlush, saveToLocalBackup]
  );

  const flushNow = useCallback(async () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (maxWaitTimerRef.current) {
      clearTimeout(maxWaitTimerRef.current);
      maxWaitTimerRef.current = null;
    }
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (hasDirtyData()) {
      await doSave();
    }
  }, [doSave, hasDirtyData]);

  /** Salva tudo e espera terminar, inclusive um salvamento já em andamento. Devolve false se algo ficou sem salvar. */
  const saveAll = useCallback(async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      while (isSavingRef.current) await new Promise((resolve) => setTimeout(resolve, 100));
      if (!hasDirtyData()) return true;
      if (attempt > 0 && retryCountRef.current > 0) return false;
      await flushNow();
    }
    return !hasDirtyData();
  }, [flushNow, hasDirtyData]);

  return {
    saveAll,
    saveStatus,
    markResultDirty,
    markNotesDirty,
    flushNow,
    hasDirtyData,
  };
}
