import { useEffect } from 'react';
import { useAuthStore } from './bridge/authStore';
import { BootCanvas } from './graphics/BootCanvas';
import { AuthOverlay } from './ui/AuthOverlay';
import { CharacterHudShell } from './ui/CharacterHudShell';

export function App() {
  const status = useAuthStore((s) => s.status);
  const bootstrapSession = useAuthStore((s) => s.bootstrapSession);

  useEffect(() => {
    void bootstrapSession();
  }, [bootstrapSession]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#0B0E14] text-[#E8E6DF]">
      <BootCanvas />

      {status === 'initializing' && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-[#0B0E14]/55">
          <div className="rounded-sm border border-[#263042] bg-[#141923]/90 px-5 py-3 backdrop-blur-md">
            <p className="font-mono text-xs tracking-wider text-[#E6A145]">
              AWAKENING RIFT SESSION...
            </p>
          </div>
        </div>
      )}

      {status === 'unauthenticated' && <AuthOverlay />}
      {status === 'authenticated' && <CharacterHudShell />}
    </main>
  );
}

export default App;
