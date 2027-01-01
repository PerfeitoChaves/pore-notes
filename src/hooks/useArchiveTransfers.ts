import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { BackupModalState } from '../components/BackupModal';
import type { ProjectTransferModalState } from '../components/ProjectTransferModal';
import type { RestorableBackup } from '../lib/backupArchive';
import { downloadBlob } from '../lib/mediaStore';
import type { ParsedProjectArchive, PlannedProjectImport } from '../lib/projectArchive';
import { saveReaderPrefs } from '../lib/readerPrefs';
import { getDaysSinceBackup, markBackupExported } from '../lib/storage';
import { mergeStudySyncData, readStudySyncData, writeStudySyncData } from '../lib/studySystem';
import type { ImportedVaultResult } from '../lib/vaultImporter';
import type { Note, UserPrefs, WorkspaceFolder, WorkspaceStructure } from '../types/note';

const HOUR_MS = 60 * 60 * 1000;
const PROJECT_FILENAME_RE = /(?:\.pore-project\.(?:json|zip|pore)|\.poreproject)$/i;

interface ImportProjectResult {
  rootFolderId: string;
  rootFolderName: string;
  areaName?: string;
  noteCount: number;
  mediaCount: number;
  firstNoteId: string | null;
}

export interface UseArchiveTransfersOptions {
  readOnly: boolean;
  /** The screen on show takes whatever is dropped, a project file as well. */
  dropsTaken: boolean;
  folders: WorkspaceFolder[];
  prefs: UserPrefs;
  getBackupSnapshot: () => Promise<{ notes: Note[]; structure: WorkspaceStructure }>;
  importProjectPlan: (plan: PlannedProjectImport) => Promise<ImportProjectResult | null>;
  importVaultPayload: (payload: ImportedVaultResult) => { noteCount: number; folderCount: number };
  restoreWorkspaceBackup: (backup: RestorableBackup) => Promise<void>;
  /** Keeps what is here now. Nothing is restored when it throws. */
  keepBefore: () => Promise<void>;
  applyPrefs: (next: UserPrefs) => void;
  setActiveFolderId: (id: string | null) => void;
  setMyDayOpen: (open: boolean) => void;
  setSidebarOpen: (open: boolean) => void;
  showFeedback: (msg: string, durationMs?: number) => void;
}

export function useArchiveTransfers({
  readOnly,
  dropsTaken,
  folders,
  prefs,
  getBackupSnapshot,
  importProjectPlan,
  importVaultPayload,
  restoreWorkspaceBackup,
  keepBefore,
  applyPrefs,
  setActiveFolderId,
  setMyDayOpen,
  setSidebarOpen,
  showFeedback,
}: UseArchiveTransfersOptions) {
  const [backupModal, setBackupModal] = useState<BackupModalState>(null);
  const [projectTransferModal, setProjectTransferModal] = useState<ProjectTransferModalState>(null);
  const [projectDropActive, setProjectDropActive] = useState(false);
  const [daysSinceBackup, setDaysSinceBackup] = useState(() => getDaysSinceBackup());

  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);
  const projectImportParentRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const timer = window.setInterval(() => setDaysSinceBackup(getDaysSinceBackup()), HOUR_MS);
    return () => window.clearInterval(timer);
  }, []);

  const handleExportBackup = useCallback(() => {
    setBackupModal({ kind: 'export' });
  }, []);

  const handleConfirmBackupDownload = useCallback(() => {
    markBackupExported();
    setDaysSinceBackup(0);
    showFeedback('Backup confirmado');
  }, [showFeedback]);

  const handleRunExportBackup = useCallback(
    async (options: { includeMedia: boolean; password?: string }) => {
      const { createBackupBlob } = await import('../lib/backupArchive');
      const snap = await getBackupSnapshot();
      const { blob, filename, mediaCount } = await createBackupBlob({
        notes: snap.notes,
        structure: snap.structure,
        prefs,
        includeMedia: options.includeMedia,
        password: options.password,
      });
      const ok = await downloadBlob(blob, filename);
      if (!ok) {
        throw new Error('Não foi possível salvar o backup no dispositivo.');
      }
      showFeedback(`Download solicitado (${mediaCount} mídias)`);
    },
    [getBackupSnapshot, prefs, showFeedback],
  );

  const applyParsedProject = useCallback(
    async (
      parsed: ParsedProjectArchive | null,
      targetParentFolderId?: string | null,
    ): Promise<boolean> => {
      if (readOnly || !parsed) return false;
      const { planProjectImport } = await import('../lib/projectArchive');
      const plan = planProjectImport(parsed, folders, {
        ...(targetParentFolderId !== undefined ? { targetParentFolderId } : {}),
      });
      const result = await importProjectPlan(plan);
      if (!result) return false;
      setMyDayOpen(false);
      setActiveFolderId(result.firstNoteId ? null : result.rootFolderId);
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setSidebarOpen(false);
      }
      const location = result.areaName
        ? `${result.areaName} › ${result.rootFolderName}`
        : result.rootFolderName;
      const pagePart =
        result.noteCount === 1 ? '1 página' : `${result.noteCount} páginas`;
      const mediaPart =
        result.mediaCount > 0
          ? ` · ${result.mediaCount} ${result.mediaCount === 1 ? 'mídia' : 'mídias'}`
          : '';
      showFeedback(`Projeto "${location}" importado (${pagePart}${mediaPart})`, 3400);
      return true;
    },
    [folders, importProjectPlan, readOnly, setActiveFolderId, setMyDayOpen, setSidebarOpen, showFeedback],
  );

  const handleOpenProjectFile = useCallback(
    async (file: File, targetParentFolderId?: string | null): Promise<boolean> => {
      if (readOnly) return false;
      try {
        const { inspectProjectFileDetailed } = await import('../lib/projectArchive');
        const inspected = await inspectProjectFileDetailed(file);
        if (inspected.kind === 'invalid') {
          showFeedback('Arquivo de projeto inválido');
          return false;
        }
        if (inspected.kind === 'encrypted') {
          setProjectTransferModal({
            kind: 'decrypt',
            buffer: inspected.buffer,
            filename: file.name,
            targetParentFolderId,
          });
          return true;
        }
        setProjectTransferModal({
          kind: 'preview',
          parsed: inspected.parsed,
          filename: file.name,
          targetParentFolderId,
        });
        return true;
      } catch (err) {
        showFeedback(err instanceof Error ? err.message : 'Falha ao ler arquivo de projeto');
        return false;
      }
    },
    [readOnly, showFeedback],
  );

  const handleTriggerImportProject = useCallback(
    (targetParentFolderId?: string | null) => {
      if (readOnly) return;
      projectImportParentRef.current = targetParentFolderId;
      projectInputRef.current?.click();
    },
    [readOnly],
  );

  const handleProjectFileChange = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      const targetParentFolderId = projectImportParentRef.current;
      projectImportParentRef.current = undefined;
      if (!file) return;
      await handleOpenProjectFile(file, targetParentFolderId);
    },
    [handleOpenProjectFile],
  );

  const handleExportProject = useCallback(
    async (folderId: string) => {
      try {
        const snapshot = await getBackupSnapshot();
        const target = snapshot.structure.folders.find((f) => f.id === folderId && !f.archived);
        if (!target) {
          showFeedback('Projeto não encontrado');
          return;
        }
        const { previewProjectExportSubtree } = await import('../lib/projectArchive');
        const summary = await previewProjectExportSubtree({
          rootFolderId: folderId,
          folders: snapshot.structure.folders,
          categories: snapshot.structure.categories,
          notes: snapshot.notes,
        });
        if (!summary) {
          showFeedback('Projeto não encontrado');
          return;
        }
        setProjectTransferModal({ kind: 'export', rootFolderId: folderId, summary });
      } catch (err) {
        showFeedback(err instanceof Error ? err.message : 'Falha ao preparar exportação');
      }
    },
    [getBackupSnapshot, showFeedback],
  );

  const handleConfirmExportProject = useCallback(
    async (options: { rootFolderId: string; includeMedia: boolean; password?: string }) => {
      const snapshot = await getBackupSnapshot();
      const target = snapshot.structure.folders.find(
        (f) => f.id === options.rootFolderId && !f.archived,
      );
      if (!target) throw new Error('Projeto não encontrado.');
      const { createProjectArchiveBlob } = await import('../lib/projectArchive');
      const { blob, filename, noteCount, mediaCount, encrypted } = await createProjectArchiveBlob({
        rootFolderId: options.rootFolderId,
        folders: snapshot.structure.folders,
        categories: snapshot.structure.categories,
        notes: snapshot.notes,
        includeMedia: options.includeMedia,
        password: options.password,
      });
      const ok = await downloadBlob(blob, filename);
      if (!ok) throw new Error('Não foi possível salvar o projeto no dispositivo.');
      const pagePart = noteCount === 1 ? '1 página' : `${noteCount} páginas`;
      const mediaPart =
        mediaCount > 0 ? ` · ${mediaCount} ${mediaCount === 1 ? 'mídia' : 'mídias'}` : '';
      const lockPart = encrypted ? ' · criptografado' : '';
      showFeedback(`Projeto "${target.name}" exportado (${pagePart}${mediaPart}${lockPart})`, 3400);
    },
    [getBackupSnapshot, showFeedback],
  );

  const handleTriggerImportBackup = useCallback(() => {
    if (readOnly) return;
    backupInputRef.current?.click();
  }, [readOnly]);

  const handleBackupFileChange = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const { inspectBackupFile } = await import('../lib/backupArchive');
        const res = await inspectBackupFile(file);
        if (res.kind === 'invalid') {
          const { inspectProjectFileDetailed } = await import('../lib/projectArchive');
          const project = await inspectProjectFileDetailed(file);
          if (project.kind === 'ready') {
            setProjectTransferModal({ kind: 'preview', parsed: project.parsed, filename: file.name });
            return;
          }
          if (project.kind === 'encrypted') {
            setProjectTransferModal({ kind: 'decrypt', buffer: project.buffer, filename: file.name });
            return;
          }
          showFeedback('Arquivo de backup inválido');
          return;
        }
        if (res.kind === 'encrypted') {
          setBackupModal({ kind: 'decrypt', buffer: res.buffer, filename: file.name });
          return;
        }
        setBackupModal({ kind: 'confirm', parsed: res.parsed });
      } catch {
        showFeedback('Falha ao ler arquivo de backup');
      }
    },
    [showFeedback],
  );

  const confirmRestoreBackup = useCallback(
    async (parsed: RestorableBackup) => {
      if (readOnly) return;
      await keepBefore();
      await restoreWorkspaceBackup(parsed);
      if (parsed.study) {
        writeStudySyncData(mergeStudySyncData(readStudySyncData(), parsed.study), 'data');
      }
      if (parsed.readerPrefs) {
        saveReaderPrefs(parsed.readerPrefs);
      }
      applyPrefs({ ...parsed.prefs, onlineGrammar: false });
      setActiveFolderId(null);
      setMyDayOpen(false);
      setBackupModal(null);
      showFeedback('Backup restaurado com sucesso');
    },
    [applyPrefs, keepBefore, readOnly, restoreWorkspaceBackup, setActiveFolderId, setMyDayOpen, showFeedback],
  );

  const handleTriggerImport = useCallback(() => {
    if (readOnly) return;
    fileInputRef.current?.click();
  }, [readOnly]);

  const handleImportFileChange = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files ? Array.from(e.target.files) : [];
      e.target.value = '';
      if (readOnly || files.length === 0) return;
      try {
        if (files.length === 1 && /\.(json|poreproject|zip|pore)$/i.test(files[0].name)) {
          const { inspectProjectFileDetailed } = await import('../lib/projectArchive');
          const project = await inspectProjectFileDetailed(files[0]);
          if (project.kind === 'ready') {
            setProjectTransferModal({
              kind: 'preview',
              parsed: project.parsed,
              filename: files[0].name,
            });
            return;
          }
          if (project.kind === 'encrypted') {
            setProjectTransferModal({
              kind: 'decrypt',
              buffer: project.buffer,
              filename: files[0].name,
            });
            return;
          }
        }
        const { parseVaultImportFiles } = await import('../lib/vaultImporter');
        const parsed = await parseVaultImportFiles(files);
        if (parsed.notes.length === 0) {
          showFeedback('Nenhuma nota .md ou planilha .csv encontrada');
          return;
        }
        const { noteCount, folderCount } = importVaultPayload(parsed);
        setActiveFolderId(null);
        setMyDayOpen(false);
        if (noteCount === 1 && folderCount === 0) {
          showFeedback('Página importada');
        } else {
          const mediaInfo = parsed.mediaCount > 0 ? ` · ${parsed.mediaCount} mídias` : '';
          showFeedback(
            `${noteCount} páginas${folderCount > 0 ? ` em ${folderCount} pastas` : ''}${mediaInfo} importadas`,
          );
        }
      } catch {
        showFeedback('Falha ao importar arquivos');
      }
    },
    [importVaultPayload, readOnly, setActiveFolderId, setMyDayOpen, showFeedback],
  );

  // Global drag-and-drop for `.pore-project.*` / `.poreproject` files anywhere in the app window.
  useEffect(() => {
    if (readOnly || dropsTaken) return;
    let dragDepth = 0;

    const mayBeProjectDrag = (dt: DataTransfer | null): boolean => {
      if (!dt || !Array.from(dt.types ?? []).includes('Files')) return false;
      const items = Array.from(dt.items ?? []).filter((it) => it.kind === 'file');
      if (items.length !== 1) return false;
      const mime = (items[0].type || '').toLowerCase();
      return (
        mime === '' ||
        mime === 'application/json' ||
        mime === 'application/zip' ||
        mime === 'application/x-zip-compressed' ||
        mime === 'application/octet-stream'
      );
    };

    const onDragEnter = (e: DragEvent) => {
      if (!mayBeProjectDrag(e.dataTransfer)) return;
      dragDepth += 1;
      setProjectDropActive(true);
    };

    const onDragLeave = () => {
      if (dragDepth > 0) dragDepth -= 1;
      if (dragDepth === 0) setProjectDropActive(false);
    };

    const onDragOverBubble = (e: DragEvent) => {
      if (e.defaultPrevented) return;
      if (mayBeProjectDrag(e.dataTransfer)) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      }
    };

    const onDropCapture = (e: DragEvent) => {
      dragDepth = 0;
      setProjectDropActive(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length !== 1) return;
      const file = files[0];
      if (!PROJECT_FILENAME_RE.test(file.name)) return;
      e.preventDefault();
      e.stopPropagation();
      void handleOpenProjectFile(file);
    };

    const onDropEnd = () => {
      dragDepth = 0;
      setProjectDropActive(false);
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragover', onDragOverBubble);
    window.addEventListener('drop', onDropCapture, true);
    window.addEventListener('drop', onDropEnd);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragover', onDragOverBubble);
      window.removeEventListener('drop', onDropCapture, true);
      window.removeEventListener('drop', onDropEnd);
    };
  }, [dropsTaken, handleOpenProjectFile, readOnly]);

  return {
    backupModal,
    setBackupModal,
    projectTransferModal,
    setProjectTransferModal,
    projectDropActive,
    daysSinceBackup,
    fileInputRef,
    backupInputRef,
    projectInputRef,
    handleExportBackup,
    handleConfirmBackupDownload,
    handleRunExportBackup,
    handleTriggerImportBackup,
    handleBackupFileChange,
    confirmRestoreBackup,
    applyParsedProject,
    handleOpenProjectFile,
    handleTriggerImportProject,
    handleProjectFileChange,
    handleExportProject,
    handleConfirmExportProject,
    handleTriggerImport,
    handleImportFileChange,
  };
}
