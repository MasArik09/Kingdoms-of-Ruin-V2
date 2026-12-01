import { create } from 'zustand';
import {
  clearAccessToken,
  postLogin,
  postLogout,
  postRegister,
  refreshAccessToken,
  setUnauthenticatedHandler,
} from './apiClient';
import { useCharacterStore } from './characterStore';

export type AuthStatus = 'initializing' | 'authenticated' | 'unauthenticated';

interface AuthStoreState {
  status: AuthStatus;
  error: string | null;
  isSubmitting: boolean;
  clearError: () => void;
  bootstrapSession: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, characterName: string) => Promise<void>;
  logout: () => Promise<void>;
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim() !== '') {
    return err.message;
  }
  return fallback;
}

export const useAuthStore = create<AuthStoreState>((set) => {
  setUnauthenticatedHandler(() => {
    clearAccessToken();
    useCharacterStore.getState().reset();
    set({ status: 'unauthenticated', error: null, isSubmitting: false });
  });

  return {
    status: 'initializing',
    error: null,
    isSubmitting: false,

    clearError: () => {
      set({ error: null });
    },

    bootstrapSession: async () => {
      set({ status: 'initializing', error: null });
      try {
        const token = await refreshAccessToken();
        if (token === null) {
          useCharacterStore.getState().reset();
          set({ status: 'unauthenticated', error: null });
          return;
        }

        await useCharacterStore.getState().fetchCharacter();
        set({ status: 'authenticated', error: null });
      } catch (err: unknown) {
        clearAccessToken();
        useCharacterStore.getState().reset();
        set({
          status: 'unauthenticated',
          error: getErrorMessage(err, 'Unable to connect to authentication server.'),
        });
      }
    },

    login: async (email: string, password: string) => {
      set({ isSubmitting: true, error: null });
      try {
        await postLogin(email, password);
        await useCharacterStore.getState().fetchCharacter();
        set({ status: 'authenticated', isSubmitting: false, error: null });
      } catch (err: unknown) {
        clearAccessToken();
        useCharacterStore.getState().reset();
        set({
          status: 'unauthenticated',
          isSubmitting: false,
          error: getErrorMessage(err, 'Failed to sign in.'),
        });
      }
    },

    register: async (email: string, password: string, characterName: string) => {
      set({ isSubmitting: true, error: null });
      try {
        await postRegister(email, password, characterName);
        await useCharacterStore.getState().fetchCharacter();
        set({ status: 'authenticated', isSubmitting: false, error: null });
      } catch (err: unknown) {
        clearAccessToken();
        useCharacterStore.getState().reset();
        set({
          status: 'unauthenticated',
          isSubmitting: false,
          error: getErrorMessage(err, 'Failed to create survivor.'),
        });
      }
    },

    logout: async () => {
      set({ isSubmitting: true, error: null });
      let logoutError: string | null = null;
      try {
        await postLogout();
      } catch (err: unknown) {
        logoutError = getErrorMessage(err, 'Failed to revoke session cleanly.');
      } finally {
        clearAccessToken();
        useCharacterStore.getState().reset();
        set({
          status: 'unauthenticated',
          isSubmitting: false,
          error: logoutError,
        });
      }
    },
  };
});
