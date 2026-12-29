// Open/closed state of the Library sheet (snapshots, changes since saved, setlists). UI only.
export type LibraryTab = "presets" | "library" | "changes" | "setlists" | "templates" | "levels" | "models" | "tone3000";

class LibrarySheet {
  open = $state(false);
  tab = $state<LibraryTab>("library");
  /** The library entry whose differences from the current sound are shown. */
  compareId = $state<string | null>(null);
  /** The library entry waiting for a "Delete?" confirmation. */
  confirmDelete = $state<string | null>(null);
  /** Show how presets come back from a backup, above the snapshots (after "Restore from a backup file" or importing one). */
  guide = $state(false);
  /** "Delete all" is waiting for its confirmation. */
  confirmDeleteAll = $state(false);
  error = $state("");
  show(tab: LibraryTab = "library") { this.open = true; this.tab = tab; this.error = ""; this.compareId = null; this.confirmDelete = null; this.confirmDeleteAll = false; }
  /** Open the snapshots with the steps for restoring a backup. */
  showRestore() { this.show("library"); this.guide = true; }
  close() { this.open = false; this.compareId = null; this.confirmDelete = null; this.confirmDeleteAll = false; this.guide = false; this.error = ""; }
}
export const librarySheet = new LibrarySheet();
