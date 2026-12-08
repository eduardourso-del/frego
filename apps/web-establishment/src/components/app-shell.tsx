'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  LayoutDashboard,
  Users,
  Target,
  Layers,
  BarChart3,
  Settings,
  Stamp,
  ClipboardList,
  BookOpen,
  MoreHorizontal,
  ChevronDown,
  X,
  LogOut,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { memberDisplayName, useBusiness, type BusinessBrand } from '@/lib/business-context';
import { API_URL } from '@/lib/api';
import { BusinessLogo } from '@/components/remote-img';
import { FregoWordmark } from '@/components/brand';
import { PendingGate } from '@/components/pending-gate';
import { BillingLocked, FeatureLocked } from '@/components/plan-lock';
import { planMenuLabel, type PlanFeature } from '@/lib/plans';

const mainNav = [
  { href: '/dashboard', label: 'Painel', icon: LayoutDashboard },
  { href: '/customers', label: 'Clientes', icon: Users },
  { href: '/audiences', label: 'Audiências', icon: Layers },
  { href: '/campaigns', label: 'Campanhas', icon: Target },
  { href: '/pesquisas', label: 'Pesquisa', icon: ClipboardList, beta: true },
  { href: '/reports', label: 'Relatórios', icon: BarChart3 },
];

const utilityNav = [
  { href: '/counter', label: 'Balcão', icon: Stamp },
  { href: '/settings', label: 'Configurações', icon: Settings },
  { href: '/guia', label: 'Guia', icon: BookOpen },
];

/** Tabs fixas no rodapé mobile — Balcão no centro. */
const mobileTabs = [
  { href: '/dashboard', label: 'Painel', icon: LayoutDashboard },
  { href: '/customers', label: 'Clientes', icon: Users },
  { href: '/counter', label: 'Balcão', icon: Stamp, emphasize: true },
  { href: '/campaigns', label: 'Campanhas', icon: Target },
] as const;

function initialsFrom(emailOrName: string | null | undefined) {
  if (!emailOrName) return 'EQ';
  const base = emailOrName.split('@')[0] ?? emailOrName;
  const parts = base.split(/[.\s_-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return base.slice(0, 2).toUpperCase();
}

function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function ShopMark({
  businesses,
  businessId,
  onSelect,
  name,
  logoUrl,
  letter,
  primary,
  title,
  planLabel,
}: {
  businesses: BusinessBrand[];
  businessId: string | null;
  onSelect: (id: string) => void;
  name: string;
  logoUrl: string | null | undefined;
  letter: string;
  primary: string;
  title?: string;
  planLabel?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const several = businesses.length > 1;

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const mark = (
    <>
      <BusinessLogo
        src={logoUrl}
        letter={letter}
        className="h-9 w-9 shrink-0 rounded-[11px] object-cover shadow-sm ring-1 ring-black/5"
        letterClassName="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] text-[15px] font-bold text-white shadow-sm"
        background={primary}
      />
      <span className="min-w-0">
        <span className="inline-flex max-w-full min-w-0 items-center gap-0.5">
          <span className="min-w-0 truncate text-[15px] font-semibold tracking-[-0.01em] text-[var(--color-ink)]">
            {name}
          </span>
          {several ? (
            <ChevronDown
              size={16}
              className={`shrink-0 text-[var(--color-neutral-400)] transition-transform ${open ? 'rotate-180' : ''}`}
              aria-hidden
            />
          ) : null}
        </span>
        {title ? (
          <span className="block truncate text-[12px] text-[var(--color-neutral-500)] md:hidden">
            {title}
          </span>
        ) : null}
      </span>
    </>
  );

  return (
    <div ref={rootRef} className="relative min-w-0 w-full flex-1">
      {several ? (
        <button
          type="button"
          className="flex w-full min-w-0 items-center gap-2.5 rounded-[12px] py-1 text-left"
          onClick={() => setOpen((value) => !value)}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label="Trocar estabelecimento"
        >
          {mark}
        </button>
      ) : (
        <div className="flex min-w-0 items-center gap-2.5 py-1">{mark}</div>
      )}
      {planLabel ? (
        <Link
          href="/settings#plano"
          className="ml-11 mt-0.5 inline-flex max-w-full items-center rounded-full bg-[var(--color-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-ink)]"
        >
          {planLabel}
        </Link>
      ) : null}
      {open && several ? (
        <ul
          role="listbox"
          aria-label="Estabelecimentos"
          className="absolute left-0 right-0 z-50 mt-1 max-h-72 overflow-auto rounded-[14px] border border-[var(--color-hairline)] bg-[var(--color-card)] p-1 shadow-[0_12px_40px_rgba(0,0,0,0.12)]"
        >
          {businesses.map((shop) => {
            const selected = shop.id === businessId;
            const shopLetter = shop.name.trim().charAt(0).toUpperCase() || 'V';
            return (
              <li key={shop.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`flex w-full items-center gap-2 rounded-[10px] px-2 py-2 text-left ${
                    selected
                      ? 'bg-[var(--color-primary-50)]'
                      : 'hover:bg-[var(--color-bg)]'
                  }`}
                  onClick={() => {
                    setOpen(false);
                    if (shop.id !== businessId) onSelect(shop.id);
                  }}
                >
                  <BusinessLogo
                    src={shop.logoUrl}
                    letter={shopLetter}
                    className="h-7 w-7 shrink-0 rounded-[8px] object-cover ring-1 ring-black/5"
                    letterClassName="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-[12px] font-bold text-white"
                    background={shop.primaryColor ?? primary}
                  />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[var(--color-ink)]">
                    {shop.name}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

type AppShellProps = {
  children: ReactNode;
  businessName?: string;
  topbar?: ReactNode;
  /** Título mostrado no header mobile quando não há topbar desktop. */
  title?: string;
  /** O guia pode ser lido enquanto o estabelecimento aguarda aprovação. */
  skipPendingGate?: boolean;
  /** Fecha a página quando o Plano atual não inclui o recurso. */
  feature?: PlanFeature;
};

export function AppShell({
  children,
  businessName,
  topbar,
  title,
  skipPendingGate = false,
  feature,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout, loading: authLoading } = useAuth();
  const {
    business,
    businesses,
    businessId,
    setBusinessId,
    loading: businessLoading,
  } = useBusiness();
  const [moreOpen, setMoreOpen] = useState(false);

  const name = businessName ?? business?.name ?? 'Frego';
  const letter = name.trim().charAt(0).toUpperCase() || 'V';
  const logoUrl = business?.logoUrl;
  const primary = business?.primaryColor ?? '#070707';
  const memberName = memberDisplayName(businesses, businessId);
  const staffLabel = memberName ?? user?.email?.split('@')[0] ?? 'Equipe';
  const staffInitials = initialsFrom(memberName ?? user?.email ?? staffLabel);
  const businessBlocked =
    business?.status === 'pending' || business?.status === 'suspended';
  const planLabel = planMenuLabel(business?.billing);
  const balcao = business?.role === 'employee';

  const visibleMain = balcao
    ? mainNav.filter(
        (item) => item.href === '/customers' || item.href === '/campaigns',
      )
    : mainNav;

  const visibleUtility = (businessBlocked
    ? utilityNav.filter((item) => item.href !== '/counter')
    : utilityNav
  ).filter((item) => !balcao || item.href !== '/settings');

  const visibleMobileTabs = (businessBlocked
    ? mobileTabs.filter((item) => item.href !== '/counter')
    : mobileTabs
  ).filter(
    (item) =>
      !balcao ||
      item.href === '/customers' ||
      item.href === '/counter' ||
      item.href === '/campaigns',
  );

  const moreActive =
    isActivePath(pathname, '/settings') ||
    isActivePath(pathname, '/reports') ||
    isActivePath(pathname, '/audiences') ||
    isActivePath(pathname, '/pesquisas') ||
    isActivePath(pathname, '/guia') ||
    moreOpen;

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!balcao) return;
    const donoOnly = [
      '/dashboard',
      '/audiences',
      '/pesquisas',
      '/reports',
      '/settings',
    ];
    if (donoOnly.some((href) => isActivePath(pathname, href))) {
      router.replace('/counter');
    }
  }, [balcao, pathname, router]);

  useEffect(() => {
    if (authLoading || businessLoading || !user || business) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await user.getIdToken();
        if (cancelled) return;
        const res = await fetch(`${API_URL}/businesses/register`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { application?: unknown };
        if (!json.application || cancelled) return;
        router.replace('/confirmar-email');
      } catch {
        // A failed lookup is not a missing cadastro.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authLoading, businessLoading, user, business, router]);

  useEffect(() => {
    document.documentElement.classList.add('app-shell-lock');
    return () => {
      document.documentElement.classList.remove('app-shell-lock');
    };
  }, []);

  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [moreOpen]);

  function NavLink({
    href,
    label,
    icon: Icon,
    beta,
    onNavigate,
  }: {
    href: string;
    label: string;
    icon: typeof LayoutDashboard;
    beta?: boolean;
    onNavigate?: () => void;
  }) {
    const active = isActivePath(pathname, href);
    return (
      <Link
        href={href}
        onClick={onNavigate}
        className={`flex min-h-11 items-center gap-3 rounded-[9px] px-2.5 text-[14px] transition-colors ${
          active
            ? 'bg-[var(--color-primary-500)] font-semibold text-[var(--color-on-primary)]'
            : 'font-medium text-[var(--color-neutral-700)] hover:bg-[var(--color-bg)]'
        }`}
      >
        <Icon
          size={18}
          strokeWidth={active ? 2.25 : 1.75}
          className={
            active
              ? 'text-[var(--color-on-primary)]'
              : 'text-[var(--color-neutral-400)]'
          }
          aria-hidden
        />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {beta ? (
          <span
            className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] ${
              active
                ? 'bg-black/10 text-[var(--color-on-primary)]'
                : 'bg-[var(--color-neutral-100)] text-[var(--color-neutral-500)]'
            }`}
          >
            Beta
          </span>
        ) : null}
      </Link>
    );
  }

  const brandMark = (
    <ShopMark
      businesses={businesses}
      businessId={businessId}
      onSelect={setBusinessId}
      name={name}
      logoUrl={logoUrl}
      letter={letter}
      primary={primary}
      title={title}
      planLabel={planLabel}
    />
  );

  return (
    <div
      className="fixed inset-0 flex overflow-hidden overscroll-none bg-[var(--color-bg)] [--app-sidebar-w:228px]"
    >
      {/* Desktop sidebar */}
      <aside className="hidden h-full w-[228px] shrink-0 flex-col border-r border-[var(--color-hairline)] bg-[var(--color-card)] px-3.5 py-5 md:flex">
        <div className="mb-5 shrink-0 px-2">
          <FregoWordmark height={22} />
          <div className="mt-4">{brandMark}</div>
        </div>

        <nav
          className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-y-contain"
          aria-label="Principal"
        >
          {visibleMain.map((item) => (
            <NavLink key={item.href} {...item} />
          ))}
        </nav>

        <div className="mt-3 flex shrink-0 flex-col gap-0.5 border-t border-[var(--color-hairline)] pt-3">
          {visibleUtility.map((item) => (
            <NavLink key={item.href} {...item} />
          ))}
          <div className="mt-2 flex items-center gap-2.5 rounded-[10px] bg-[var(--color-bg)] p-2.5">
            <div
              className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-[12px] font-semibold text-white"
              style={{ background: 'var(--color-ink)' }}
              aria-hidden
            >
              {staffInitials}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold text-[var(--color-ink)]">
                {staffLabel}
              </div>
              {user ? (
                <button
                  type="button"
                  onClick={() => logout()}
                  className="text-[11px] text-[var(--color-neutral-400)] hover:text-[var(--color-primary-500)]"
                >
                  Sair
                </button>
              ) : (
                <Link
                  href="/login"
                  className="text-[11px] text-[var(--color-primary-500)]"
                >
                  Entrar
                </Link>
              )}
            </div>
          </div>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Mobile top chrome */}
        <header className="safe-top sticky top-0 z-30 flex shrink-0 items-center justify-between gap-3 border-b border-[var(--color-hairline)] bg-[var(--color-card)]/95 px-4 py-3 backdrop-blur-md md:hidden">
          {brandMark}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--color-bg)] text-[var(--color-ink)] ring-1 ring-[var(--color-hairline)]"
            aria-label="Mais opções"
          >
            <span
              className="flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-semibold text-white"
              style={{ background: 'var(--color-ink)' }}
            >
              {staffInitials}
            </span>
          </button>
        </header>

        {topbar ? (
          <div className="hidden shrink-0 md:block">{topbar}</div>
        ) : null}

        <div className="min-h-0 flex-1 scroll-smooth overflow-auto overscroll-y-contain">
          <div className="pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-0">
            <div key={businessId ?? 'none'}>
              {skipPendingGate ? (
                children
              ) : (
                <PendingGate>
                  {business?.billing?.mode === 'locked' && pathname !== '/settings' ? (
                    <BillingLocked owner={business.role === 'owner'} />
                  ) : feature &&
                    business?.billing?.mode === 'open' &&
                    !business.billing.features[feature] ? (
                    <FeatureLocked
                      feature={feature}
                      owner={business.role === 'owner'}
                      currentTier={business.billing.tier}
                    >
                      {children}
                    </FeatureLocked>
                  ) : (
                    children
                  )}
                </PendingGate>
              )}
            </div>
          </div>
        </div>

        {/* Mobile bottom tabs */}
        <nav
          className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-[var(--color-hairline)] bg-[var(--color-card)]/95 backdrop-blur-md md:hidden"
          aria-label="Navegação principal"
        >
          <div
            className={`mx-auto grid max-w-lg px-1 pt-1.5 pb-[max(0.35rem,env(safe-area-inset-bottom))] ${
              visibleMobileTabs.length >= 4
                ? 'grid-cols-5'
                : visibleMobileTabs.length === 2
                  ? 'grid-cols-3'
                  : 'grid-cols-4'
            }`}
          >
            {visibleMobileTabs.map((item) => {
              const active = isActivePath(pathname, item.href);
              const Icon = item.icon;
              const emphasize = 'emphasize' in item && item.emphasize;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`relative flex flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-semibold tracking-[-0.01em] transition-colors ${
                    active
                      ? 'text-[var(--color-primary-500)]'
                      : 'text-[var(--color-neutral-400)]'
                  }`}
                >
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-[14px] transition-all ${
                      emphasize
                        ? active
                          ? 'bg-[var(--color-primary-500)] text-[var(--color-on-primary)]'
                          : 'bg-[var(--color-ink)] text-[var(--color-card)]'
                        : active
                          ? 'bg-[var(--color-primary-50)]'
                          : ''
                    }`}
                  >
                    <Icon
                      size={emphasize ? 20 : 20}
                      strokeWidth={active || emphasize ? 2.25 : 1.75}
                      className={
                        emphasize
                          ? 'text-white'
                          : active
                            ? 'text-[var(--color-primary-500)]'
                            : 'text-[var(--color-neutral-400)]'
                      }
                      aria-hidden
                    />
                  </span>
                  {item.label}
                </Link>
              );
            })}

            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className={`relative flex flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-semibold tracking-[-0.01em] transition-colors ${
                moreActive
                  ? 'text-[var(--color-primary-500)]'
                  : 'text-[var(--color-neutral-400)]'
              }`}
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-[14px] ${
                  moreActive ? 'bg-[var(--color-primary-50)]' : ''
                }`}
              >
                <MoreHorizontal
                  size={20}
                  strokeWidth={moreActive ? 2.25 : 1.75}
                  aria-hidden
                />
              </span>
              Mais
            </button>
          </div>
        </nav>
      </div>

      {/* Mobile "Mais" sheet */}
      {moreOpen ? (
        <div className="fixed inset-0 z-50 md:hidden" role="presentation">
          <button
            type="button"
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
            aria-label="Fechar"
            onClick={() => setMoreOpen(false)}
          />
          <div
            className="safe-bottom absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-auto rounded-t-[22px] bg-[var(--color-card)] shadow-[0_-12px_40px_rgba(16,24,40,0.18)]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="more-sheet-title"
          >
            <div className="sticky top-0 flex items-center justify-between border-b border-[var(--color-hairline)] bg-[var(--color-card)] px-5 py-4">
              <div>
                <p
                  id="more-sheet-title"
                  className="text-[17px] font-semibold text-[var(--color-ink)]"
                >
                  Mais
                </p>
                <p className="text-[13px] text-[var(--color-neutral-500)]">
                  {balcao ? 'O guia e a conta' : 'Pesquisa, audiências, relatórios, o guia e a conta'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--color-bg)] text-[var(--color-neutral-600)]"
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </div>

            <div className="px-4 py-4">
              <div className="mb-4 flex items-center gap-3 rounded-[16px] bg-[var(--color-bg)] p-3.5">
                <BusinessLogo
                  src={logoUrl}
                  letter={letter}
                  className="h-12 w-12 rounded-[14px] object-cover ring-1 ring-black/5"
                  letterClassName="flex h-12 w-12 items-center justify-center rounded-[14px] text-[18px] font-bold text-white"
                  background={primary}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold text-[var(--color-ink)]">
                    {name}
                  </p>
                  <p className="truncate text-[13px] text-[var(--color-neutral-500)]">
                    {user?.email ?? 'Equipe'}
                  </p>
                  {planLabel ? (
                    <Link
                      href="/settings#plano"
                      onClick={() => setMoreOpen(false)}
                      className="mt-1 inline-flex text-[12px] font-semibold text-[var(--color-ink)]"
                    >
                      {planLabel}
                    </Link>
                  ) : null}
                </div>
              </div>

              {businesses.length > 1 ? (
                <div className="mb-4">
                  <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--color-neutral-400)]">
                    Loja ativa
                  </p>
                  <ul className="flex flex-col gap-0.5">
                    {businesses.map((shop) => {
                      const selected = shop.id === businessId;
                      const shopLetter =
                        shop.name.trim().charAt(0).toUpperCase() || 'V';
                      return (
                        <li key={shop.id}>
                          <button
                            type="button"
                            onClick={() => {
                              if (shop.id !== businessId) setBusinessId(shop.id);
                              setMoreOpen(false);
                            }}
                            className={`flex min-h-11 w-full items-center gap-2.5 rounded-[12px] px-2.5 text-left ${
                              selected
                                ? 'bg-[var(--color-primary-50)] text-[var(--color-ink)]'
                                : 'text-[var(--color-ink)] hover:bg-[var(--color-bg)]'
                            }`}
                            aria-current={selected ? 'true' : undefined}
                          >
                            <BusinessLogo
                              src={shop.logoUrl}
                              letter={shopLetter}
                              className="h-8 w-8 shrink-0 rounded-[9px] object-cover ring-1 ring-black/5"
                              letterClassName="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] text-[13px] font-bold text-white"
                              background={shop.primaryColor ?? primary}
                            />
                            <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">
                              {shop.name}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              <div className="flex flex-col gap-0.5">
                {balcao ? null : (
                  <>
                    <NavLink
                      href="/pesquisas"
                      label="Pesquisa"
                      icon={ClipboardList}
                      beta
                      onNavigate={() => setMoreOpen(false)}
                    />
                    <NavLink
                      href="/audiences"
                      label="Audiências"
                      icon={Layers}
                      onNavigate={() => setMoreOpen(false)}
                    />
                    <NavLink
                      href="/reports"
                      label="Relatórios"
                      icon={BarChart3}
                      onNavigate={() => setMoreOpen(false)}
                    />
                    <NavLink
                      href="/settings"
                      label="Configurações"
                      icon={Settings}
                      onNavigate={() => setMoreOpen(false)}
                    />
                  </>
                )}
                <NavLink
                  href="/guia"
                  label="Guia"
                  icon={BookOpen}
                  onNavigate={() => setMoreOpen(false)}
                />
                {!businessBlocked ? (
                  <NavLink
                    href="/counter"
                    label="Balcão"
                    icon={Stamp}
                    onNavigate={() => setMoreOpen(false)}
                  />
                ) : null}
              </div>

              <div className="mt-4 border-t border-[var(--color-hairline)] pt-4">
                {user ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      void logout();
                    }}
                    className="flex min-h-11 w-full items-center gap-3 rounded-[12px] px-2.5 text-[14px] font-semibold text-[var(--color-danger)]"
                  >
                    <LogOut size={18} aria-hidden />
                    Sair da conta
                  </button>
                ) : (
                  <Link
                    href="/login"
                    onClick={() => setMoreOpen(false)}
                    className="flex min-h-11 items-center gap-3 rounded-[12px] px-2.5 text-[14px] font-semibold text-[var(--color-primary-500)]"
                  >
                    Entrar
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
