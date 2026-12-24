import { computed, ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import {
  deletePreparedAccount,
  firebaseErrorCode,
  isFirebaseConfigured,
  prepareDeleteAccount,
  requestPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signOutCloud,
  signUpWithEmail,
  subscribeAuth,
  type CloudUser,
} from './firebase';
import {
  deleteCloudUserData,
  loadCloudSettings,
  saveCloudSettings,
} from './cloud';

export const useCloudStore = defineStore('cloud', () => {
  const configured = computed(() => isFirebaseConfigured());
  const ready = ref(!isFirebaseConfigured());
  const user = shallowRef<CloudUser | null>(null);
  const syncEnabled = ref(false);
  const syncing = ref(false);
  const lastSyncAt = ref<number | null>(null);
  let started = false;
  let unsubscribe: (() => void) | null = null;

  function start(): void {
    if (started) return;
    started = true;
    if (!configured.value) {
      ready.value = true;
      return;
    }
    unsubscribe = subscribeAuth((nextUser) => {
      user.value = nextUser;
      if (!nextUser) {
        syncEnabled.value = false;
        syncing.value = false;
        ready.value = true;
        return;
      }
      const uid = nextUser.uid;
      void loadCloudSettings(uid)
        .then((settings) => {
          if (user.value?.uid === uid) syncEnabled.value = settings.syncEnabled;
        })
        .catch(() => {
          if (user.value?.uid === uid) syncEnabled.value = false;
        })
        .finally(() => {
          if (user.value?.uid === uid) ready.value = true;
        });
    });
  }

  function stop(): void {
    unsubscribe?.();
    unsubscribe = null;
    started = false;
  }

  async function signIn(email: string, password: string): Promise<void> {
    await signInWithEmail(email, password);
  }

  async function signUp(email: string, password: string): Promise<void> {
    await signUpWithEmail(email, password);
  }

  async function signInGoogle(): Promise<void> {
    await signInWithGoogle();
  }

  async function resetPassword(email: string): Promise<void> {
    await requestPasswordReset(email);
  }

  async function signOutUser(): Promise<void> {
    await signOutCloud();
    syncEnabled.value = false;
    syncing.value = false;
    lastSyncAt.value = null;
  }

  async function deleteAccount(password?: string): Promise<void> {
    const current = user.value;
    if (!current) throw new Error('auth/required');
    await prepareDeleteAccount(password);
    await deleteCloudUserData(current.uid);
    await deletePreparedAccount();
    syncEnabled.value = false;
    syncing.value = false;
    lastSyncAt.value = null;
  }

  async function setSyncEnabled(enabled: boolean): Promise<void> {
    const current = user.value;
    if (!current) throw new Error('auth/required');
    await saveCloudSettings(current.uid, { syncEnabled: enabled });
    syncEnabled.value = enabled;
    if (!enabled) syncing.value = false;
  }

  function authErrorCode(error: unknown): string {
    return firebaseErrorCode(error);
  }

  return {
    configured,
    ready,
    user,
    syncEnabled,
    syncing,
    lastSyncAt,
    start,
    stop,
    signIn,
    signUp,
    signInGoogle,
    resetPassword,
    signOutUser,
    deleteAccount,
    setSyncEnabled,
    authErrorCode,
  };
});
