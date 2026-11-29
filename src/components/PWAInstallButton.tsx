import React, { useState } from 'react';
import { Check, Download, Laptop, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../store/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'settings' | 'compact';
}

export function PWAInstallButton({ variant = 'settings' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (variant === 'compact') {
    if (isInstalled || (!isInstallable && !isIOS)) return null;
    return (
      <>
        <button
          type="button"
          onClick={() => (isInstallable ? install() : setShowGuide(true))}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          Instalar aplicação
        </button>
        {showGuide && <InstallGuideModal isIOS={isIOS} onClose={() => setShowGuide(false)} />}
      </>
    );
  }

  // Settings panel variant: always renders clear status or install action
  if (isInstalled) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ok)] whitespace-nowrap">
        <Check className="w-3.5 h-3.5" />
        Instalada como app local
      </span>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-medium hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap"
      >
        <Download className="w-3.5 h-3.5" />
        Instalar Caderno
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap"
      >
        <Laptop className="w-3.5 h-3.5" />
        {isIOS ? 'Instalar no iPad / iPhone' : 'Como instalar no Windows'}
      </button>
      {showGuide && <InstallGuideModal isIOS={isIOS} onClose={() => setShowGuide(false)} />}
    </>
  );
}

function InstallGuideModal({ isIOS, onClose }: { isIOS: boolean; onClose: () => void }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Instruções de instalação local"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4 shadow-lg"
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-sm font-semibold text-[var(--ink)]">
            {isIOS ? 'Instalar no iPad ou iPhone' : 'Instalar no Windows (Edge / Chrome)'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1 text-[var(--ink-3)] hover:text-[var(--ink)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isIOS ? (
          <ol className="text-xs text-[var(--ink-2)] space-y-2 list-decimal list-inside leading-relaxed">
            <li>Toque no botão Partilhar na barra do Safari.</li>
            <li>Deslize para baixo e escolha Adicionar ao ecrã principal.</li>
            <li>Abra o Caderno diretamente em ecrã inteiro sem barra do navegador.</li>
          </ol>
        ) : (
          <ol className="text-xs text-[var(--ink-2)] space-y-2 list-decimal list-inside leading-relaxed">
            <li>Abra o Caderno numa janela própria do Microsoft Edge ou Google Chrome.</li>
            <li>Clique no ícone de instalação na barra de endereço ou no menu Aplicações → Instalar este site como aplicação.</li>
            <li>Afixe na barra de tarefas do Windows para abrir instantaneamente e estudar offline com a ASUS Pen.</li>
          </ol>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--surface)] text-xs font-medium"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--ink-2)] shadow-md"
    >
      <WifiOff className="w-3.5 h-3.5 text-[var(--warn)]" />
      <span>Modo offline · Dados e PDFs locais ativos</span>
    </div>
  );
}
