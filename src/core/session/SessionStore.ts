import { create } from 'zustand';

export type DatabaseStatus = 'UNINITIALIZED' | 'INITIALIZING' | 'READY' | 'ERROR';

export interface SessionState {
  activeOwnerId: string | null;
  activeOwnerName: string | null;
  activeBusinessId: string | null;
  activeBusinessName: string | null;
  activeCurrencyCode: string;
  isLocked: boolean;
  dbStatus: DatabaseStatus;
  dbSchemaVersion: number | null;
  sqlCipherVersion: string | null;
  lastError: string | null;
  setDatabaseReady: (schemaVersion: number, sqlCipherVersion: string | null) => void;
  setDatabaseInitializing: () => void;
  setDatabaseError: (errorMessage: string) => void;
  setActiveOwner: (ownerId: string | null, ownerName: string | null) => void;
  setActiveBusiness: (
    businessId: string | null,
    businessName: string | null,
    currencyCode?: string
  ) => void;
  setLocked: (locked: boolean) => void;
  resetSessionState: () => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  activeOwnerId: null,
  activeOwnerName: null,
  activeBusinessId: null,
  activeBusinessName: null,
  activeCurrencyCode: 'INR',
  isLocked: false,
  dbStatus: 'UNINITIALIZED',
  dbSchemaVersion: null,
  sqlCipherVersion: null,
  lastError: null,

  setDatabaseInitializing: () =>
    set({
      dbStatus: 'INITIALIZING',
      lastError: null,
    }),

  setDatabaseReady: (schemaVersion, sqlCipherVersion) =>
    set({
      dbStatus: 'READY',
      dbSchemaVersion: schemaVersion,
      sqlCipherVersion,
      lastError: null,
    }),

  setDatabaseError: (errorMessage) =>
    set({
      dbStatus: 'ERROR',
      lastError: errorMessage,
    }),

  setActiveOwner: (ownerId, ownerName) =>
    set({
      activeOwnerId: ownerId,
      activeOwnerName: ownerName,
      activeBusinessId: null,
      activeBusinessName: null,
      activeCurrencyCode: 'INR',
    }),

  setActiveBusiness: (businessId, businessName, currencyCode = 'INR') =>
    set({
      activeBusinessId: businessId,
      activeBusinessName: businessName,
      activeCurrencyCode: currencyCode,
    }),

  setLocked: (locked) => set({ isLocked: locked }),

  resetSessionState: () =>
    set({
      activeOwnerId: null,
      activeOwnerName: null,
      activeBusinessId: null,
      activeBusinessName: null,
      activeCurrencyCode: 'INR',
      isLocked: false,
    }),
}));
