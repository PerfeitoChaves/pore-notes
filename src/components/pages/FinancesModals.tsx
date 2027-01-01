import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useModalStage } from '../ModalPresence';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import {
  EXPENSE_NATURE_META,
  FINANCE_ACCOUNT_TYPES,
  FINANCE_BANK_BRANDS,
  FINANCE_BRAND_GROUPS,
  FINANCE_CARD_PRESETS,
  FINANCE_CATEGORIES,
  FINANCE_CURRENCIES,
  FINANCE_CYCLES,
  FINANCE_SERVICE_PRESETS,
  FIRST_BALANCE_DATE,
  formatCentsForInput,
  formatMoney,
  formatSignedCentsForInput,
  getAccountTypeMeta,
  getCategoryMeta,
  getDefaultNatureForCategory,
  getFinanceBrand,
  getTodayIsoLocal,
  getFinanceCardsForBank,
  makeFinanceAccountId,
  makeFinanceGoalId,
  matchFinanceBankBrand,
  matchFinanceBrandByName,
  parseMoneyInputToCents,
  parseSignedMoneyInputToCents,
  resolveFinanceCardArt,
  searchFinanceBrands,
  type AccountType,
  type BillingCycle,
  type CurrencyCode,
  type ExpenseNature,
  type FinanceAccount,
  type FinanceBrandGroup,
  type FinanceCategory,
  type FinanceGoal,
  type FinanceItem,
  type FinanceKind,
  type FinanceServicePreset,
} from '../../lib/finances';
import {
  buildItemsFromImport,
  parseStatementImport,
  type CreditCardInvoice,
  type ImportedStatementRow,
} from '../../lib/financesAnalytics';
import { saveRasterImageFile, type SafeRasterImageMime } from '../../lib/mediaStore';
import { FinanceBadge, FinanceBankBadge, FinanceCardArt } from '../FinanceBadge';
import {
  ArrowLeftRightIcon,
  CheckIcon,
  CloseIcon,
  ImageIcon,
  SearchIcon,
  TrashIcon,
  UploadIcon,
} from '../Icons';

const ALLOWED_ICON_IMAGE_SPECS: Record<
  string,
  { mime: SafeRasterImageMime; ext: string }
> = {
  'image/png': { mime: 'image/png', ext: 'png' },
  'image/jpeg': { mime: 'image/jpeg', ext: 'jpg' },
  'image/webp': { mime: 'image/webp', ext: 'webp' },
  'image/gif': { mime: 'image/gif', ext: 'gif' },
};
const MAX_CUSTOM_ICON_BYTES = 2 * 1024 * 1024;
const FEATURED_MODAL_PRESET_IDS = [
  'appletv',
  'netflix',
  'spotify',
  'youtube',
  'prime',
  'disney',
  'icloud',
  'chatgpt',
  'claude',
  'ifood',
  'uber',
  'nubank',
] as const;

const COLOR_SWATCHES = [
  '#18181B',
  '#E50914',
  '#16A34A',
  '#2563EB',
  '#6366F1',
  '#9333EA',
  '#DB2777',
  '#EA580C',
  '#0284C7',
] as const;

export const ACCOUNT_TEMPLATES: readonly {
  name: string;
  type: AccountType;
  institution?: string;
  icon?: string;
  cardArt?: string;
  color: string;
  creditLimitCents?: number;
}[] = [
  { name: 'Conta Principal', type: 'checking', color: '#2563EB' },
  { name: 'Cartão Nubank', type: 'credit', institution: 'Nubank', icon: 'nubank', cardArt: 'nubank', color: '#820AD1', creditLimitCents: 5000_00 },
  { name: 'Conta Nubank', type: 'checking', institution: 'Nubank', icon: 'nubank', color: '#820AD1' },
  { name: 'Conta Inter', type: 'savings', institution: 'Inter', icon: 'inter', color: '#FF7A00' },
  { name: 'Conta Itaú', type: 'checking', institution: 'Itaú', icon: 'itau', color: '#EC7000' },
  { name: 'BTG Pactual', type: 'investment', institution: 'BTG Pactual', icon: 'btg', color: '#001E62' },
  { name: 'XP Investimentos', type: 'investment', institution: 'XP', icon: 'xp', color: '#18181B' },
  { name: 'Carteira (Dinheiro)', type: 'cash', color: '#CA8A04' },
];

export const GOAL_TEMPLATES: readonly {
  name: string;
  icon: string;
  color: string;
  targetCents: number;
}[] = [
  { name: 'Reserva de emergência', icon: '🛡️', color: '#16A34A', targetCents: 15000_00 },
  { name: 'Viagem', icon: '✈️', color: '#0284C7', targetCents: 5000_00 },
  { name: 'Equipamento / Setup', icon: '💻', color: '#6366F1', targetCents: 6000_00 },
  { name: 'Investimentos', icon: '📈', color: '#0D9488', targetCents: 10000_00 },
];

/* ─────────────────────────── Item Editor Draft & Modal ─────────────────────────── */

export interface EditorDraft {
  editingId: string | null;
  /** When opened from a specific month occurrence, allows editing ONLY this month's amount. */
  occurrenceDate?: string;
  overrideOnly: boolean;
  name: string;
  amountText: string;
  kind: FinanceKind;
  cycle: BillingCycle;
  category: FinanceCategory;
  nature: ExpenseNature | '';
  startDate: string;
  isInstallment: boolean;
  installments: number;
  icon: string;
  color: string;
  accountId: string;
  toAccountId: string;
  billMonth: string;
  tagsText: string;
  paymentMethod: string;
  notes: string;
  active: boolean;
  autoPay: boolean;
}

export function createDraftFromItem(
  item: FinanceItem,
  currency: CurrencyCode,
  occurrenceDate?: string,
  occurrenceAmountCents?: number,
): EditorDraft {
  const effectiveCents = occurrenceAmountCents ?? item.amountCents;
  const hasOverrideForDate = Boolean(
    occurrenceDate &&
      item.amountOverrides &&
      Object.prototype.hasOwnProperty.call(item.amountOverrides, occurrenceDate),
  );
  return {
    editingId: item.id,
    occurrenceDate,
    overrideOnly: hasOverrideForDate,
    name: item.name,
    amountText: formatCentsForInput(effectiveCents, currency),
    kind: item.kind,
    cycle: item.cycle,
    category: item.category,
    nature: item.nature ?? '',
    startDate: item.startDate,
    isInstallment: Boolean(item.installments && item.installments >= 2),
    installments: item.installments ?? 3,
    icon: item.icon ?? '',
    color: item.color ?? getCategoryMeta(item.category).color,
    accountId: item.accountId ?? '',
    toAccountId: item.toAccountId ?? '',
    billMonth: item.billMonth ?? '',
    tagsText: (item.tags ?? []).join(', '),
    paymentMethod: item.paymentMethod ?? '',
    notes: item.notes ?? '',
    active: item.active,
    autoPay: Boolean(item.autoPay),
  };
}

export function createEmptyDraft(
  defaultDate: string,
  preset?: FinanceServicePreset,
  currency: CurrencyCode = 'BRL',
  defaultKind: FinanceKind = 'expense',
  defaultAccountId = '',
): EditorDraft {
  if (preset) {
    return {
      editingId: null,
      overrideOnly: false,
      name: preset.name,
      amountText: preset.suggestedCents ? formatCentsForInput(preset.suggestedCents, currency) : '',
      kind: preset.kind,
      cycle: preset.cycle,
      category: preset.category,
      nature: '',
      startDate: defaultDate,
      isInstallment: false,
      installments: 3,
      icon: preset.id,
      color: preset.color,
      accountId: defaultAccountId,
      toAccountId: '',
      billMonth: '',
      tagsText: '',
      paymentMethod: '',
      notes: '',
      active: true,
      autoPay: preset.kind === 'subscription' || preset.kind === 'income',
    };
  }
  if (defaultKind === 'income') {
    return {
      editingId: null,
      overrideOnly: false,
      name: '',
      amountText: '',
      kind: 'income',
      cycle: 'monthly',
      category: 'salario',
      nature: '',
      startDate: defaultDate,
      isInstallment: false,
      installments: 3,
      icon: 'salario',
      color: '#15803D',
      accountId: defaultAccountId,
      toAccountId: '',
      billMonth: '',
      tagsText: '',
      paymentMethod: '',
      notes: '',
      active: true,
      autoPay: false,
    };
  }
  if (defaultKind === 'transfer') {
    return {
      editingId: null,
      overrideOnly: false,
      name: 'Transferência',
      amountText: '',
      kind: 'transfer',
      cycle: 'once',
      category: 'transferencia',
      nature: '',
      startDate: defaultDate,
      isInstallment: false,
      installments: 3,
      icon: '',
      color: '#4F46E5',
      accountId: defaultAccountId,
      toAccountId: '',
      billMonth: '',
      tagsText: '',
      paymentMethod: '',
      notes: '',
      active: true,
      autoPay: true,
    };
  }
  return {
    editingId: null,
    overrideOnly: false,
    name: '',
    amountText: '',
    kind: defaultKind,
    cycle: defaultKind === 'subscription' ? 'monthly' : 'once',
    category: defaultKind === 'subscription' ? 'streaming' : 'outros',
    nature: '',
    startDate: defaultDate,
    isInstallment: false,
    installments: 3,
    icon: '',
    color: defaultKind === 'subscription' ? '#18181B' : '#EA580C',
    accountId: defaultAccountId,
    toAccountId: '',
    billMonth: '',
    tagsText: '',
    paymentMethod: '',
    notes: '',
    active: true,
    autoPay: defaultKind === 'subscription',
  };
}

export function FinanceItemModal({
  draft: initialDraft,
  currency,
  accounts,
  initialPickerOpen = false,
  onSave,
  onDelete,
  onClose,
}: {
  draft: EditorDraft;
  currency: CurrencyCode;
  accounts: readonly FinanceAccount[];
  initialPickerOpen?: boolean;
  onSave: (draft: EditorDraft) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}) {
  const stage = useModalStage();

  const [draft, setDraft] = useState<EditorDraft>(initialDraft);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(initialPickerOpen);
  const [brandQuery, setBrandQuery] = useState('');
  const [brandGroup, setBrandGroup] = useState<FinanceBrandGroup | 'all'>('all');
  const [iconError, setIconError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const iconFileRef = useRef<HTMLInputElement>(null);
  useFocusTrap(dialogRef, true);

  useEffect(() => {
    if (!initialPickerOpen) nameInputRef.current?.focus();
  }, [initialPickerOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const applyPreset = (preset: FinanceServicePreset) => {
    setDraft((prev) => ({
      ...prev,
      name: preset.name,
      amountText:
        prev.amountText.trim() || !preset.suggestedCents
          ? prev.amountText
          : formatCentsForInput(preset.suggestedCents, currency),
      kind: preset.kind,
      cycle: preset.cycle,
      category: preset.category,
      icon: preset.id,
      color: preset.color,
      autoPay: preset.kind === 'subscription',
      isInstallment: false,
    }));
    setError(null);
    setIconError(null);
  };

  const applyBrandVisuals = (brand: FinanceServicePreset) => {
    setDraft((prev) => ({
      ...prev,
      icon: brand.id,
      color: brand.color,
      ...(prev.kind !== 'transfer' ? { category: brand.category } : {}),
    }));
    setIconError(null);
  };

  const handleIconFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const spec = ALLOWED_ICON_IMAGE_SPECS[file.type];
    if (!spec) {
      setIconError('Use uma imagem PNG, JPG, WebP ou GIF.');
      return;
    }
    if (file.size > MAX_CUSTOM_ICON_BYTES) {
      setIconError('Imagem muito grande (máx. 2 MB).');
      return;
    }
    try {
      const stored = await saveRasterImageFile(file, spec.mime, `finance-logo.${spec.ext}`);
      setDraft((prev) => ({ ...prev, icon: `media:${stored.id}` }));
      setIconError(null);
    } catch {
      setIconError('Não foi possível salvar a imagem localmente.');
    }
  };

  const detectedBrand = useMemo(() => {
    if (draft.icon.trim() || !draft.name.trim()) return undefined;
    return matchFinanceBrandByName(draft.name);
  }, [draft.icon, draft.name]);

  const featuredPresets = useMemo(
    () =>
      FEATURED_MODAL_PRESET_IDS.map((id) => FINANCE_SERVICE_PRESETS.find((p) => p.id === id)).filter(
        (p): p is FinanceServicePreset => Boolean(p),
      ),
    [],
  );

  const filteredBrands = useMemo(
    () => searchFinanceBrands(brandQuery, brandGroup),
    [brandQuery, brandGroup],
  );

  const activeBrand = draft.icon.trim() ? getFinanceBrand(draft.icon) : undefined;
  const isCustomMediaIcon = draft.icon.trim().startsWith('media:');
  const emojiInputValue = activeBrand || isCustomMediaIcon ? '' : draft.icon;

  const amountCentsPreview = parseMoneyInputToCents(draft.amountText);
  const currencySymbol = FINANCE_CURRENCIES.find((c) => c.code === currency)?.symbol ?? 'R$';
  const isIncome = draft.kind === 'income';
  const isTransfer = draft.kind === 'transfer';
  const activeAccounts = accounts.filter((a) => !a.archived);
  const availableCategories = FINANCE_CATEGORIES.filter((c) => {
    if (isTransfer) return c.flow === 'transfer';
    if (isIncome) return c.flow === 'income' || c.id === draft.category;
    return c.flow === 'expense' || c.id === draft.category;
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) {
      setError(
        isIncome
          ? 'Informe o nome da receita (ex.: Salário, Freelance).'
          : isTransfer
            ? 'Informe uma descrição para a transferência.'
            : 'Informe o nome da assinatura ou gasto.',
      );
      nameInputRef.current?.focus();
      return;
    }
    if (parseMoneyInputToCents(draft.amountText) <= 0) {
      setError('Informe um valor maior que zero.');
      return;
    }
    if (isTransfer && activeAccounts.length >= 2) {
      if (!draft.accountId || !draft.toAccountId) {
        setError('Escolha a conta de origem e a conta de destino.');
        return;
      }
      if (draft.accountId === draft.toAccountId) {
        setError('Origem e destino precisam ser contas diferentes.');
        return;
      }
    }
    onSave(draft);
  };

  return (
    <div className="picker-backdrop" data-motion={stage} role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className="fin-modal" data-motion={stage}
        role="dialog"
        aria-modal="true"
        aria-label={draft.editingId ? 'Editar lançamento' : 'Novo lançamento financeiro'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fin-modal-head">
          <h2 className="fin-modal-title">
            {draft.editingId
              ? 'Editar lançamento'
              : isIncome
                ? 'Nova receita / entrada'
                : isTransfer
                  ? 'Nova transferência'
                  : 'Novo gasto ou assinatura'}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="fin-modal-body">
          {!isTransfer && !draft.editingId && (
            <div className="fin-form-field">
              <div className="fin-field-head-row">
                <label>Atalhos populares</label>
                <button
                  type="button"
                  className="fin-link-btn"
                  onClick={() => setPickerOpen((v) => !v)}
                >
                  {pickerOpen ? 'Ocultar catálogo' : `Ver todas (${FINANCE_SERVICE_PRESETS.length})`}
                </button>
              </div>
              <div className="fin-preset-strip">
                {featuredPresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`fin-preset-pill${draft.icon === preset.id ? ' is-selected' : ''}`}
                    onClick={() => applyPreset(preset)}
                  >
                    <FinanceBadge
                      item={{
                        name: preset.name,
                        icon: preset.id,
                        color: preset.color,
                        category: preset.category,
                      }}
                      size="xs"
                    />
                    <span>{preset.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="fin-kind-toggle fin-kind-toggle--4" role="radiogroup" aria-label="Tipo de lançamento">
            <button
              type="button"
              role="radio"
              aria-checked={draft.kind === 'expense'}
              className={`fin-kind-btn${draft.kind === 'expense' ? ' is-active' : ''}`}
              onClick={() =>
                setDraft((p) => ({
                  ...p,
                  kind: 'expense',
                  category:
                    FINANCE_CATEGORIES.find((c) => c.id === p.category)?.flow === 'expense'
                      ? p.category
                      : 'outros',
                  autoPay: false,
                }))
              }
            >
              Gasto
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={draft.kind === 'subscription'}
              className={`fin-kind-btn${draft.kind === 'subscription' ? ' is-active' : ''}`}
              onClick={() =>
                setDraft((p) => ({
                  ...p,
                  kind: 'subscription',
                  cycle: p.cycle === 'once' ? 'monthly' : p.cycle,
                  category:
                    FINANCE_CATEGORIES.find((c) => c.id === p.category)?.flow === 'expense'
                      ? p.category
                      : 'streaming',
                  isInstallment: false,
                  autoPay: true,
                }))
              }
            >
              Assinatura
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={draft.kind === 'income'}
              className={`fin-kind-btn fin-kind-btn--income${draft.kind === 'income' ? ' is-active' : ''}`}
              onClick={() =>
                setDraft((p) => ({
                  ...p,
                  kind: 'income',
                  category:
                    FINANCE_CATEGORIES.find((c) => c.id === p.category)?.flow === 'income'
                      ? p.category
                      : 'salario',
                  color: '#15803D',
                  isInstallment: false,
                  autoPay: false,
                }))
              }
            >
              Receita (+)
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={draft.kind === 'transfer'}
              className={`fin-kind-btn fin-kind-btn--transfer${draft.kind === 'transfer' ? ' is-active' : ''}`}
              onClick={() =>
                setDraft((p) => ({
                  ...p,
                  kind: 'transfer',
                  name: p.editingId ? p.name : p.name || 'Transferência',
                  category: 'transferencia',
                  cycle: 'once',
                  color: '#4F46E5',
                  isInstallment: false,
                  autoPay: false,
                }))
              }
            >
              Transf.
            </button>
          </div>

          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-name-input">Nome</label>
              <div className="fin-name-with-badge">
                <button
                  type="button"
                  className="fin-badge-trigger"
                  onClick={() => setPickerOpen((v) => !v)}
                  title="Escolher marca, ícone ou enviar logo"
                  aria-label="Escolher marca ou ícone"
                >
                  <FinanceBadge
                    item={{
                      name: draft.name || 'Item',
                      icon: draft.icon || undefined,
                      color: draft.color,
                      category: draft.category,
                    }}
                    size="lg"
                  />
                </button>
                <input
                  ref={nameInputRef}
                  id="fin-name-input"
                  type="text"
                  className="fin-input"
                  placeholder={
                    isIncome
                      ? 'Ex.: Salário, Freelance, Dividendos'
                      : isTransfer
                        ? 'Ex.: Reserva do mês, Pix Nubank'
                        : 'Ex.: Apple TV+, Netflix, iFood, Aluguel'
                  }
                  maxLength={80}
                  value={draft.name}
                  onChange={(e) => {
                    setDraft((p) => ({ ...p, name: e.target.value }));
                    if (error) setError(null);
                  }}
                />
              </div>
              {detectedBrand && (
                <div className="fin-detected-chip">
                  <span>
                    Marca detectada: <strong>{detectedBrand.name}</strong>
                  </span>
                  <button
                    type="button"
                    className="fin-link-btn"
                    onClick={() => applyBrandVisuals(detectedBrand)}
                  >
                    Aplicar cor e categoria
                  </button>
                </div>
              )}
            </div>

            <div className="fin-form-field">
              <label htmlFor="fin-amount-input">
                {draft.isInstallment
                  ? `Valor da parcela (${currencySymbol})`
                  : `Valor (${currencySymbol})`}
              </label>
              <input
                id="fin-amount-input"
                type="text"
                inputMode="decimal"
                className="fin-input"
                placeholder={currency === 'USD' ? '15.99' : '44,90'}
                value={draft.amountText}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, amountText: e.target.value }));
                  if (error) setError(null);
                }}
              />
            </div>
          </div>

          {pickerOpen && (
            <div className="fin-brand-picker" role="region" aria-label="Seletor de marca e ícone">
              <div className="fin-brand-picker-top">
                <div className="kanban-search-box fin-brand-picker-search">
                  <SearchIcon size={14} />
                  <input
                    type="text"
                    placeholder="Buscar Apple TV+, Netflix, Nubank, iFood…"
                    value={brandQuery}
                    onChange={(e) => setBrandQuery(e.target.value)}
                    aria-label="Buscar marca ou app"
                    autoFocus={initialPickerOpen}
                  />
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setPickerOpen(false)}
                  aria-label="Fechar seletor de marcas"
                >
                  <CloseIcon size={14} />
                </button>
              </div>

              <div className="fin-cat-strip" role="group" aria-label="Filtrar marcas por grupo">
                <button
                  type="button"
                  className={`fin-cat-chip${brandGroup === 'all' ? ' is-active' : ''}`}
                  onClick={() => setBrandGroup('all')}
                >
                  Todos ({FINANCE_SERVICE_PRESETS.length})
                </button>
                {FINANCE_BRAND_GROUPS.map((grp) => (
                  <button
                    key={grp.id}
                    type="button"
                    className={`fin-cat-chip${brandGroup === grp.id ? ' is-active' : ''}`}
                    onClick={() => setBrandGroup(grp.id)}
                  >
                    {grp.label}
                  </button>
                ))}
              </div>

              {filteredBrands.length === 0 ? (
                <div className="fin-inline-empty">
                  Nenhuma marca encontrada para "{brandQuery}". Use um emoji ou envie uma imagem abaixo.
                </div>
              ) : (
                <div className="fin-brand-grid">
                  {filteredBrands.map((brand) => {
                    const isSel = draft.icon === brand.id;
                    return (
                      <button
                        key={brand.id}
                        type="button"
                        className={`fin-brand-grid-btn${isSel ? ' is-selected' : ''}`}
                        onClick={() => {
                          if (!draft.editingId && !draft.name.trim()) {
                            applyPreset(brand);
                          } else {
                            applyBrandVisuals(brand);
                          }
                          setPickerOpen(false);
                        }}
                      >
                        <FinanceBadge
                          item={{
                            name: brand.name,
                            icon: brand.id,
                            color: brand.color,
                            category: brand.category,
                          }}
                          size="sm"
                        />
                        <span>{brand.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="fin-brand-picker-foot">
                <input
                  ref={iconFileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  style={{ display: 'none' }}
                  onChange={handleIconFileChange}
                />
                <button
                  type="button"
                  className="spec-ghost-btn"
                  onClick={() => iconFileRef.current?.click()}
                >
                  <ImageIcon size={14} />
                  <span>Enviar imagem</span>
                </button>
                <button
                  type="button"
                  className="spec-ghost-btn"
                  onClick={() => {
                    setDraft((p) => ({ ...p, icon: '' }));
                    setIconError(null);
                  }}
                >
                  Automático
                </button>
                {iconError && <span className="fin-picker-err">{iconError}</span>}
              </div>
            </div>
          )}

          {draft.editingId && draft.occurrenceDate && draft.cycle !== 'once' && (
            <label className="fin-check-row fin-override-box">
              <input
                type="checkbox"
                checked={draft.overrideOnly}
                onChange={(e) => setDraft((p) => ({ ...p, overrideOnly: e.target.checked }))}
              />
              <span>
                Alterar valor <strong>somente em {draft.occurrenceDate.split('-').reverse().join('/')}</strong> (ideal para contas variáveis como luz, água ou mercado)
              </span>
            </label>
          )}

          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-date-input">
                {isIncome
                  ? 'Data de recebimento'
                  : draft.isInstallment
                    ? '1ª parcela'
                    : draft.cycle === 'once'
                      ? 'Data'
                      : 'Data de cobrança'}
              </label>
              <input
                id="fin-date-input"
                type="date"
                className="fin-input"
                value={draft.startDate}
                onChange={(e) => setDraft((p) => ({ ...p, startDate: e.target.value }))}
              />
            </div>

            <div className="fin-form-field">
              <label htmlFor="fin-cycle-select">Frequência</label>
              <select
                id="fin-cycle-select"
                className="fin-input"
                disabled={draft.isInstallment}
                value={draft.isInstallment ? 'monthly' : draft.cycle}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, cycle: e.target.value as BillingCycle }))
                }
              >
                {FINANCE_CYCLES.map((cy) => (
                  <option key={cy.id} value={cy.id}>
                    {cy.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {draft.kind === 'expense' && (
            <div className="fin-form-row">
              <label className="fin-check-row">
                <input
                  type="checkbox"
                  checked={draft.isInstallment}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      isInstallment: e.target.checked,
                      cycle: e.target.checked ? 'monthly' : p.cycle,
                    }))
                  }
                />
                <span>Compra parcelada</span>
              </label>

              {draft.isInstallment && (
                <div className="fin-form-field">
                  <label htmlFor="fin-inst-input">
                    Parcelas
                    {amountCentsPreview > 0
                      ? ` · Total ${formatMoney(amountCentsPreview * draft.installments, currency)}`
                      : ''}
                  </label>
                  <input
                    id="fin-inst-input"
                    type="number"
                    min={2}
                    max={48}
                    className="fin-input"
                    value={draft.installments}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      setDraft((p) => ({
                        ...p,
                        installments: Number.isFinite(val) ? Math.max(2, Math.min(48, val)) : 2,
                      }));
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {isTransfer ? (
            <div className="fin-form-row">
              <div className="fin-form-field">
                <label htmlFor="fin-account-select">Conta de origem</label>
                <select
                  id="fin-account-select"
                  className="fin-input"
                  value={draft.accountId}
                  onChange={(e) => setDraft((p) => ({ ...p, accountId: e.target.value }))}
                >
                  <option value="">Selecione a origem</option>
                  {activeAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({getAccountTypeMeta(acc.type).shortLabel})
                    </option>
                  ))}
                </select>
              </div>
              <div className="fin-form-field">
                <label htmlFor="fin-to-account-select">Conta / cartão destino</label>
                <select
                  id="fin-to-account-select"
                  className="fin-input"
                  value={draft.toAccountId}
                  onChange={(e) => setDraft((p) => ({ ...p, toAccountId: e.target.value }))}
                >
                  <option value="">Selecione o destino</option>
                  {activeAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({getAccountTypeMeta(acc.type).shortLabel})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="fin-form-row">
              <div className="fin-form-field">
                <label htmlFor="fin-category-select">Categoria</label>
                <select
                  id="fin-category-select"
                  className="fin-input"
                  value={draft.category}
                  onChange={(e) => {
                    const nextCat = e.target.value as FinanceCategory;
                    setDraft((p) => {
                      const prevCatColor = getCategoryMeta(p.category).color.toUpperCase();
                      const isDefaultColor =
                        p.color.toUpperCase() === '#18181B' ||
                        p.color.toUpperCase() === prevCatColor;
                      return {
                        ...p,
                        category: nextCat,
                        ...(isDefaultColor && !p.icon
                          ? { color: getCategoryMeta(nextCat).color }
                          : {}),
                      };
                    });
                  }}
                >
                  {availableCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>

              {activeAccounts.length > 0 ? (
                <div className="fin-form-field">
                  <label htmlFor="fin-account-select">Conta / Cartão</label>
                  <select
                    id="fin-account-select"
                    className="fin-input"
                    value={draft.accountId}
                    onChange={(e) => {
                      const nextAccId = e.target.value;
                      const acc = activeAccounts.find((a) => a.id === nextAccId);
                      setDraft((p) => ({
                        ...p,
                        accountId: nextAccId,
                        paymentMethod: acc ? acc.name : p.paymentMethod,
                      }));
                    }}
                  >
                    <option value="">Sem conta vinculada</option>
                    {activeAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="fin-form-field">
                  <label htmlFor="fin-payment-input">Pagamento / Conta (opcional)</label>
                  <input
                    id="fin-payment-input"
                    type="text"
                    className="fin-input"
                    placeholder="Ex.: Nubank, Pix, Débito"
                    maxLength={40}
                    value={draft.paymentMethod}
                    onChange={(e) => setDraft((p) => ({ ...p, paymentMethod: e.target.value }))}
                  />
                </div>
              )}
            </div>
          )}

          {!isIncome && !isTransfer && (
            <div className="fin-form-row">
              <div className="fin-form-field">
                <label htmlFor="fin-nature-select">Classificação (50/30/20)</label>
                <select
                  id="fin-nature-select"
                  className="fin-input"
                  value={draft.nature}
                  onChange={(e) => setDraft((p) => ({ ...p, nature: e.target.value as ExpenseNature | '' }))}
                >
                  <option value="">
                    Automático ({EXPENSE_NATURE_META.find((m) => m.id === getDefaultNatureForCategory(draft.category))?.label})
                  </option>
                  {EXPENSE_NATURE_META.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="fin-form-field">
                <label htmlFor="fin-tags-input">Tags (separadas por vírgula)</label>
                <input
                  id="fin-tags-input"
                  type="text"
                  className="fin-input"
                  placeholder="Ex.: trabalho, viagem, carro"
                  maxLength={120}
                  value={draft.tagsText}
                  onChange={(e) => setDraft((p) => ({ ...p, tagsText: e.target.value }))}
                />
              </div>
            </div>
          )}

          {(isIncome || isTransfer) && (
            <div className="fin-form-field">
              <label htmlFor="fin-tags-input">Tags (opcional)</label>
              <input
                id="fin-tags-input"
                type="text"
                className="fin-input"
                placeholder="Ex.: cliente-x, fixo, reserva"
                maxLength={120}
                value={draft.tagsText}
                onChange={(e) => setDraft((p) => ({ ...p, tagsText: e.target.value }))}
              />
            </div>
          )}

          <div className="fin-form-row">
            <div className="fin-form-field">
              <div className="fin-field-head-row">
                <label htmlFor="fin-icon-input">Emoji ou logo</label>
                <button
                  type="button"
                  className="fin-link-btn"
                  onClick={() => setPickerOpen(true)}
                >
                  Escolher marca
                </button>
              </div>
              <input
                id="fin-icon-input"
                type="text"
                className="fin-input"
                placeholder={
                  activeBrand
                    ? `Marca ativa: ${activeBrand.name}`
                    : isCustomMediaIcon
                      ? 'Imagem personalizada ativa'
                      : 'Automático pela descrição ou emoji (ex.: 🎵)'
                }
                maxLength={16}
                value={emojiInputValue}
                onChange={(e) => setDraft((p) => ({ ...p, icon: e.target.value }))}
              />
            </div>

            <div className="fin-form-field">
              <label>Cor do selo</label>
              <div className="fin-swatches">
                {COLOR_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`fin-swatch${draft.color.toUpperCase() === hex ? ' is-selected' : ''}`}
                    style={{ background: hex }}
                    aria-label={`Cor ${hex}`}
                    onClick={() => setDraft((p) => ({ ...p, color: hex }))}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="fin-form-field">
            <label htmlFor="fin-notes-input">Observações (opcional)</label>
            <input
              id="fin-notes-input"
              type="text"
              className="fin-input"
              placeholder="Plano família, comprovante, detalhe da compra…"
              maxLength={300}
              value={draft.notes}
              onChange={(e) => setDraft((p) => ({ ...p, notes: e.target.value }))}
            />
          </div>

          <label className="fin-check-row">
            <input
              type="checkbox"
              checked={draft.autoPay}
              onChange={(e) => setDraft((p) => ({ ...p, autoPay: e.target.checked }))}
            />
            <span>
              {isIncome
                ? 'Marcar recebimentos de dias anteriores como recebidos automaticamente'
                : 'Marcar lançamentos de dias anteriores como efetivados automaticamente'}
            </span>
          </label>

          {draft.editingId && (
            <label className="fin-check-row">
              <input
                type="checkbox"
                checked={!draft.active}
                onChange={(e) => setDraft((p) => ({ ...p, active: !e.target.checked }))}
              />
              <span>Pausar lançamento (mantém histórico sem gerar novos lançamentos)</span>
            </label>
          )}

          {error && (
            <p style={{ margin: 0, fontSize: 'var(--text-13)', color: 'var(--danger)' }} role="alert">
              {error}
            </p>
          )}

          <div className="fin-modal-foot">
            <div className="fin-modal-foot-left">
              {draft.editingId && onDelete && (
                <button
                  type="button"
                  className="fin-btn-danger"
                  onClick={() => onDelete(draft.editingId!)}
                >
                  <TrashIcon size={14} />
                  <span>Excluir</span>
                </button>
              )}
            </div>
            <div className="fin-modal-foot-right">
              <button type="button" className="spec-ghost-btn" onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="spec-primary-btn">
                {draft.editingId ? 'Salvar' : 'Adicionar'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─────────────────────────── Account Editor Modal ─────────────────────────── */

export interface AccountDraft {
  editingId: string | null;
  name: string;
  institution: string;
  icon: string;
  cardArt: string;
  type: AccountType;
  color: string;
  balanceText: string;
  balanceDate: string;
  limitText: string;
  closingDayText: string;
  dueDayText: string;
}

export function createAccountDraft(
  currency: CurrencyCode,
  account?: FinanceAccount,
  preset?: (typeof ACCOUNT_TEMPLATES)[number],
): AccountDraft {
  if (account) {
    return {
      editingId: account.id,
      name: account.name,
      institution: account.institution ?? '',
      icon: account.icon ?? '',
      cardArt: account.cardArt ?? '',
      type: account.type,
      color: account.color ?? getAccountTypeMeta(account.type).color,
      balanceText: formatSignedCentsForInput(account.balanceCents, currency),
      balanceDate: account.balanceDate ?? FIRST_BALANCE_DATE,
      limitText: account.creditLimitCents
        ? formatCentsForInput(account.creditLimitCents, currency)
        : '',
      closingDayText: account.closingDay ? String(account.closingDay) : '',
      dueDayText: account.dueDay ? String(account.dueDay) : '',
    };
  }
  if (preset) {
    return {
      editingId: null,
      name: preset.name,
      institution: preset.institution ?? '',
      icon: preset.icon ?? '',
      cardArt: preset.cardArt ?? '',
      type: preset.type,
      color: preset.color,
      balanceText: '',
      balanceDate: getTodayIsoLocal(),
      limitText: preset.creditLimitCents
        ? formatCentsForInput(preset.creditLimitCents, currency)
        : '',
      closingDayText: preset.type === 'credit' ? '3' : '',
      dueDayText: preset.type === 'credit' ? '10' : '',
    };
  }
  return {
    editingId: null,
    name: '',
    institution: '',
    icon: '',
    cardArt: '',
    type: 'checking',
    color: '#2563EB',
    balanceText: '',
    balanceDate: getTodayIsoLocal(),
    limitText: '',
    closingDayText: '',
    dueDayText: '',
  };
}

export function FinanceAccountModal({
  draft: initialDraft,
  currency,
  onSave,
  onDelete,
  onClose,
}: {
  draft: AccountDraft;
  currency: CurrencyCode;
  onSave: (account: FinanceAccount) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}) {
  const stage = useModalStage();

  const [draft, setDraft] = useState<AccountDraft>(initialDraft);
  const [error, setError] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [showAllCards, setShowAllCards] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const cardFileRef = useRef<HTMLInputElement>(null);
  const bankLogoFileRef = useRef<HTMLInputElement>(null);
  useFocusTrap(dialogRef, true);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const currencySymbol = FINANCE_CURRENCIES.find((c) => c.code === currency)?.symbol ?? 'R$';

  const matchedBankBrand = useMemo(() => {
    const explicit = draft.icon.trim() ? getFinanceBrand(draft.icon) : undefined;
    if (explicit?.isBank) return explicit;
    return matchFinanceBankBrand(draft.institution, draft.name);
  }, [draft.icon, draft.institution, draft.name]);

  const bankCardOptions = useMemo(() => {
    if (showAllCards || !matchedBankBrand) return FINANCE_CARD_PRESETS;
    const forBank = getFinanceCardsForBank(matchedBankBrand.id);
    return forBank.length > 0 ? forBank : FINANCE_CARD_PRESETS;
  }, [showAllCards, matchedBankBrand]);

  const activeCardPreset = useMemo(
    () =>
      draft.type === 'credit'
        ? resolveFinanceCardArt({
            name: draft.name || 'Cartão',
            institution: draft.institution || undefined,
            icon: draft.icon || undefined,
            cardArt: draft.cardArt || undefined,
          })
        : undefined,
    [draft.type, draft.name, draft.institution, draft.icon, draft.cardArt],
  );

  const handleAccountMediaUpload = async (
    e: ChangeEvent<HTMLInputElement>,
    target: 'cardArt' | 'icon',
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const spec = ALLOWED_ICON_IMAGE_SPECS[file.type];
    if (!spec) {
      setMediaError('Use uma imagem PNG, JPG, WebP ou GIF.');
      return;
    }
    if (file.size > MAX_CUSTOM_ICON_BYTES) {
      setMediaError('Imagem muito grande (máx. 2 MB).');
      return;
    }
    try {
      const prefix = target === 'cardArt' ? 'finance-card' : 'finance-bank-logo';
      const stored = await saveRasterImageFile(file, spec.mime, `${prefix}.${spec.ext}`);
      setDraft((prev) => ({ ...prev, [target]: `media:${stored.id}` }));
      setMediaError(null);
    } catch {
      setMediaError('Não foi possível salvar a imagem localmente.');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const name = draft.name.trim();
    if (!name) {
      setError('Informe o nome da conta ou cartão.');
      nameRef.current?.focus();
      return;
    }
    const balanceCents = draft.balanceText.trim()
      ? parseSignedMoneyInputToCents(draft.balanceText)
      : 0;
    const creditLimitCents =
      draft.type === 'credit' ? parseMoneyInputToCents(draft.limitText) : 0;
    const parseDay = (raw: string): number | undefined => {
      const n = Number.parseInt(raw, 10);
      return Number.isFinite(n) && n >= 1 && n <= 31 ? n : undefined;
    };
    const closingDay = draft.type === 'credit' ? parseDay(draft.closingDayText) : undefined;
    const dueDay = draft.type === 'credit' ? parseDay(draft.dueDayText) : undefined;
    const institution = draft.institution.trim().slice(0, 40) || undefined;
    const icon = draft.icon.trim().slice(0, 64) || undefined;
    const cardArt = draft.type === 'credit' ? draft.cardArt.trim().slice(0, 64) || undefined : undefined;

    onSave({
      id: draft.editingId ?? makeFinanceAccountId(),
      name: name.slice(0, 60),
      type: draft.type,
      ...(institution ? { institution } : {}),
      ...(icon ? { icon } : {}),
      ...(cardArt ? { cardArt } : {}),
      color: draft.color,
      balanceCents,
      balanceDate: draft.balanceDate || getTodayIsoLocal(),
      ...(creditLimitCents > 0 ? { creditLimitCents } : {}),
      ...(closingDay ? { closingDay } : {}),
      ...(dueDay ? { dueDay } : {}),
    });
  };

  return (
    <div className="picker-backdrop" data-motion={stage} role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className="fin-modal" data-motion={stage}
        role="dialog"
        aria-modal="true"
        aria-label={draft.editingId ? 'Editar conta ou cartão' : 'Nova conta ou cartão'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fin-modal-head">
          <h2 className="fin-modal-title">
            {draft.editingId ? 'Editar conta / cartão' : 'Nova conta ou cartão'}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="fin-modal-body">
          <div className="fin-form-field">
            <label>Banco / Instituição (atalhos)</label>
            <div className="fin-bank-strip">
              {FINANCE_BANK_BRANDS.map((bank) => (
                <button
                  key={bank.id}
                  type="button"
                  className={`fin-preset-pill${draft.icon === bank.id ? ' is-selected' : ''}`}
                  onClick={() => {
                    setDraft((p) => ({
                      ...p,
                      icon: bank.id,
                      institution: bank.name,
                      color: bank.color,
                      cardArt: '',
                      name: p.name.trim() ? p.name : bank.name,
                    }));
                    setMediaError(null);
                  }}
                >
                  <FinanceBadge
                    item={{
                      name: bank.name,
                      icon: bank.id,
                      color: bank.color,
                      category: bank.category,
                    }}
                    size="xs"
                  />
                  <span>{bank.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-acc-name">Nome</label>
              <div className="fin-name-with-badge">
                <FinanceBankBadge
                  account={{
                    name: draft.name || 'Conta',
                    type: draft.type,
                    institution: draft.institution || undefined,
                    color: draft.color,
                    icon: draft.icon || undefined,
                  }}
                  size="md"
                />
                <input
                  ref={nameRef}
                  id="fin-acc-name"
                  type="text"
                  className="fin-input"
                  placeholder="Ex.: Nubank Ultravioleta"
                  maxLength={60}
                  value={draft.name}
                  onChange={(e) => {
                    setDraft((p) => ({ ...p, name: e.target.value }));
                    if (error) setError(null);
                  }}
                />
              </div>
            </div>

            <div className="fin-form-field">
              <label htmlFor="fin-acc-type">Tipo</label>
              <select
                id="fin-acc-type"
                className="fin-input"
                value={draft.type}
                onChange={(e) => {
                  const nextType = e.target.value as AccountType;
                  setDraft((p) => ({
                    ...p,
                    type: nextType,
                    color: getAccountTypeMeta(nextType).color,
                  }));
                }}
              >
                {FINANCE_ACCOUNT_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="fin-form-field">
            <label htmlFor="fin-acc-inst">Instituição / Banco (opcional)</label>
            <input
              id="fin-acc-inst"
              type="text"
              className="fin-input"
              placeholder="Ex.: Nubank, Itaú, Inter, C6, BTG…"
              maxLength={40}
              value={draft.institution}
              onChange={(e) => setDraft((p) => ({ ...p, institution: e.target.value }))}
            />
          </div>

          {draft.type === 'credit' ? (
            <>
              <div className="fin-form-field fin-card-picker">
                <div className="fin-field-head-row">
                  <label>Visual do cartão</label>
                  <button
                    type="button"
                    className="fin-link-btn"
                    onClick={() => setShowAllCards((v) => !v)}
                  >
                    {showAllCards || !matchedBankBrand
                      ? matchedBankBrand
                        ? `Só ${matchedBankBrand.name}`
                        : `${FINANCE_CARD_PRESETS.length} cartões`
                      : `Ver todos (${FINANCE_CARD_PRESETS.length})`}
                  </button>
                </div>

                <div className="fin-card-picker-layout">
                  <div className="fin-card-picker-preview">
                    <FinanceCardArt
                      account={{
                        name: draft.name || 'Cartão de crédito',
                        institution: draft.institution || undefined,
                        icon: draft.icon || undefined,
                        color: draft.color,
                        cardArt: draft.cardArt || undefined,
                      }}
                      variant="full"
                    />
                  </div>
                  <div className="fin-card-picker-side">
                    <div className="fin-card-picker-strip" role="group" aria-label="Modelos de cartão">
                      {bankCardOptions.map((card) => {
                        const isSel =
                          draft.cardArt === card.id ||
                          (!draft.cardArt && activeCardPreset?.id === card.id);
                        return (
                          <button
                            key={card.id}
                            type="button"
                            className={`fin-card-picker-btn${isSel ? ' is-selected' : ''}`}
                            title={`${card.name} · ${card.tierLabel}`}
                            aria-label={`${card.name} (${card.tierLabel})`}
                            aria-pressed={isSel}
                            onClick={() => {
                              setDraft((p) => ({
                                ...p,
                                cardArt: card.id,
                                color: card.accent,
                                ...(p.icon.startsWith('media:') ? {} : { icon: card.bankId }),
                              }));
                              setMediaError(null);
                            }}
                          >
                            <img
                              src={card.imagePath}
                              alt=""
                              className="fin-card-art-img"
                              loading="lazy"
                              decoding="async"
                              draggable={false}
                            />
                          </button>
                        );
                      })}
                    </div>

                    <div className="fin-brand-picker-foot">
                      <input
                        ref={cardFileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        style={{ display: 'none' }}
                        onChange={(e) => void handleAccountMediaUpload(e, 'cardArt')}
                      />
                      <button
                        type="button"
                        className="spec-ghost-btn"
                        onClick={() => cardFileRef.current?.click()}
                      >
                        <ImageIcon size={14} />
                        <span>Enviar foto do cartão</span>
                      </button>
                      {draft.cardArt && (
                        <button
                          type="button"
                          className="spec-ghost-btn"
                          onClick={() => {
                            setDraft((p) => ({ ...p, cardArt: '' }));
                            setMediaError(null);
                          }}
                        >
                          Automático
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                {mediaError && <span className="fin-picker-err">{mediaError}</span>}
              </div>

              <div className="fin-form-row">
                <div className="fin-form-field">
                  <label htmlFor="fin-acc-limit">Limite do cartão ({currencySymbol})</label>
                  <input
                    id="fin-acc-limit"
                    type="text"
                    inputMode="decimal"
                    className="fin-input"
                    placeholder="5000,00"
                    value={draft.limitText}
                    onChange={(e) => setDraft((p) => ({ ...p, limitText: e.target.value }))}
                  />
                </div>
                <div className="fin-form-field">
                  <label htmlFor="fin-acc-bal">Ajuste / fatura anterior ({currencySymbol})</label>
                  <input
                    id="fin-acc-bal"
                    type="text"
                    inputMode="decimal"
                    className="fin-input"
                    placeholder="0,00"
                    value={draft.balanceText}
                    onChange={(e) => setDraft((p) => ({ ...p, balanceText: e.target.value }))}
                  />
                </div>
              </div>
              <p className="fin-field-hint">
                As compras deste cartão entram na conta a partir da fatura que ainda não venceu.
              </p>

              <div className="fin-form-row">
                <div className="fin-form-field">
                  <label htmlFor="fin-acc-close">Dia de fechamento (1–31)</label>
                  <input
                    id="fin-acc-close"
                    type="number"
                    min={1}
                    max={31}
                    className="fin-input"
                    placeholder="Ex.: 3"
                    value={draft.closingDayText}
                    onChange={(e) => setDraft((p) => ({ ...p, closingDayText: e.target.value }))}
                  />
                </div>
                <div className="fin-form-field">
                  <label htmlFor="fin-acc-due">Dia de vencimento (1–31)</label>
                  <input
                    id="fin-acc-due"
                    type="number"
                    min={1}
                    max={31}
                    className="fin-input"
                    placeholder="Ex.: 10"
                    value={draft.dueDayText}
                    onChange={(e) => setDraft((p) => ({ ...p, dueDayText: e.target.value }))}
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="fin-form-field">
                <label>Logo do banco (personalizado)</label>
                <div className="fin-brand-picker-foot">
                  <input
                    ref={bankLogoFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    style={{ display: 'none' }}
                    onChange={(e) => void handleAccountMediaUpload(e, 'icon')}
                  />
                  <button
                    type="button"
                    className="spec-ghost-btn"
                    onClick={() => bankLogoFileRef.current?.click()}
                  >
                    <ImageIcon size={14} />
                    <span>Enviar logo</span>
                  </button>
                  {draft.icon && (
                    <button
                      type="button"
                      className="spec-ghost-btn"
                      onClick={() => {
                        setDraft((p) => ({ ...p, icon: '' }));
                        setMediaError(null);
                      }}
                    >
                      Automático
                    </button>
                  )}
                  {mediaError && <span className="fin-picker-err">{mediaError}</span>}
                </div>
              </div>

              <div className="fin-form-row">
                <div className="fin-form-field">
                  <label htmlFor="fin-acc-bal">Saldo ({currencySymbol})</label>
                  <input
                    id="fin-acc-bal"
                    type="text"
                    inputMode="decimal"
                    className="fin-input"
                    placeholder="Ex.: 2500,00"
                    value={draft.balanceText}
                    // Someone correcting the balance types what the bank shows today.
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, balanceText: e.target.value, balanceDate: getTodayIsoLocal() }))
                    }
                  />
                </div>
                <div className="fin-form-field">
                  <label htmlFor="fin-acc-bal-date">Saldo do dia</label>
                  <input
                    id="fin-acc-bal-date"
                    type="date"
                    className="fin-input"
                    value={draft.balanceDate}
                    onChange={(e) => setDraft((p) => ({ ...p, balanceDate: e.target.value }))}
                  />
                </div>
              </div>
              <p className="fin-field-hint">
                O que for pago ou recebido a partir desse dia entra na conta sozinho, mês após mês.
              </p>
            </>
          )}

          <div className="fin-form-field">
            <label>Cor</label>
            <div className="fin-swatches">
              {COLOR_SWATCHES.slice(1).map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className={`fin-swatch${draft.color.toUpperCase() === hex ? ' is-selected' : ''}`}
                  style={{ background: hex }}
                  aria-label={`Cor ${hex}`}
                  onClick={() => setDraft((p) => ({ ...p, color: hex }))}
                />
              ))}
            </div>
          </div>

          {error && (
            <p style={{ margin: 0, fontSize: 'var(--text-13)', color: 'var(--danger)' }} role="alert">
              {error}
            </p>
          )}

          <div className="fin-modal-foot">
            <div className="fin-modal-foot-left">
              {draft.editingId && onDelete && (
                <button
                  type="button"
                  className="fin-btn-danger"
                  onClick={() => onDelete(draft.editingId!)}
                >
                  <TrashIcon size={14} />
                  <span>Excluir</span>
                </button>
              )}
            </div>
            <div className="fin-modal-foot-right">
              <button type="button" className="spec-ghost-btn" onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="spec-primary-btn">
                {draft.editingId ? 'Salvar' : 'Adicionar'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─────────────────────────── Pay Credit Card Invoice Modal ─────────────────────────── */

export function PayInvoiceModal({
  invoice,
  sourceAccounts,
  currency,
  todayIso,
  onConfirm,
  onClose,
}: {
  invoice: CreditCardInvoice;
  sourceAccounts: readonly FinanceAccount[];
  currency: CurrencyCode;
  todayIso: string;
  onConfirm: (params: {
    cardAccountId: string;
    sourceAccountId: string;
    amountCents: number;
    date: string;
    billMonth: string;
    note?: string;
  }) => void;
  onClose: () => void;
}) {
  const stage = useModalStage();

  const [sourceId, setSourceId] = useState(sourceAccounts[0]?.id ?? '');
  const [amountText, setAmountText] = useState(formatCentsForInput(invoice.remainingCents, currency));
  const [date, setDate] = useState(todayIso);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const amtRef = useRef<HTMLInputElement>(null);
  useFocusTrap(dialogRef, true);

  useEffect(() => {
    amtRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const amountCents = parseMoneyInputToCents(amountText);
    if (!sourceId) {
      setError('Cadastre uma conta corrente para debitar o pagamento.');
      return;
    }
    if (amountCents <= 0) {
      setError('Informe um valor maior que zero.');
      return;
    }
    onConfirm({
      cardAccountId: invoice.account.id,
      sourceAccountId: sourceId,
      amountCents,
      date,
      billMonth: invoice.invoiceMonthKey,
      note: note.trim() || undefined,
    });
  };

  const currencySymbol = FINANCE_CURRENCIES.find((c) => c.code === currency)?.symbol ?? 'R$';

  return (
    <div className="picker-backdrop" data-motion={stage} role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className="fin-modal" data-motion={stage}
        role="dialog"
        aria-modal="true"
        aria-label={`Pagar fatura ${invoice.account.name}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fin-modal-head">
          <h2 className="fin-modal-title">Pagar fatura · {invoice.account.name}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="fin-modal-body">
          <p className="fin-empty-desc" style={{ margin: 0 }}>
            Fatura de <strong>{invoice.invoiceLabel}</strong> · Valor em aberto:{' '}
            <strong>{formatMoney(invoice.remainingCents, currency)}</strong>. Será registrada uma
            transferência real debitando a conta escolhida sem duplicar nos gastos do mês.
          </p>

          <div className="fin-form-field">
            <label htmlFor="fin-pay-src">Debitar de qual conta?</label>
            <select
              id="fin-pay-src"
              className="fin-input"
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
            >
              {sourceAccounts.length === 0 ? (
                <option value="">Nenhuma conta corrente cadastrada</option>
              ) : (
                sourceAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({getAccountTypeMeta(acc.type).shortLabel})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-pay-amt">Valor do pagamento ({currencySymbol})</label>
              <input
                ref={amtRef}
                id="fin-pay-amt"
                type="text"
                inputMode="decimal"
                className="fin-input"
                value={amountText}
                onChange={(e) => {
                  setAmountText(e.target.value);
                  if (error) setError(null);
                }}
              />
            </div>
            <div className="fin-form-field">
              <label htmlFor="fin-pay-date">Data do pagamento</label>
              <input
                id="fin-pay-date"
                type="date"
                className="fin-input"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>

          <div className="fin-form-field">
            <label htmlFor="fin-pay-note">Observação (opcional)</label>
            <input
              id="fin-pay-note"
              type="text"
              className="fin-input"
              placeholder="Ex.: Pagamento total via Pix / débito automático"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {error && (
            <p style={{ margin: 0, fontSize: 'var(--text-13)', color: 'var(--danger)' }} role="alert">
              {error}
            </p>
          )}

          <div className="fin-modal-foot">
            <div className="fin-modal-foot-left" />
            <div className="fin-modal-foot-right">
              <button type="button" className="spec-ghost-btn" onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="spec-primary-btn">
                <CheckIcon size={14} />
                <span>Confirmar pagamento</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─────────────────────────── Goal Editor Modal ─────────────────────────── */

export interface GoalDraft {
  editingId: string | null;
  name: string;
  icon: string;
  targetText: string;
  currentText: string;
  deadline: string;
  color: string;
  notes: string;
}

export function createGoalDraft(
  currency: CurrencyCode,
  goal?: FinanceGoal,
  template?: (typeof GOAL_TEMPLATES)[number],
): GoalDraft {
  if (goal) {
    return {
      editingId: goal.id,
      name: goal.name,
      icon: goal.icon ?? '🎯',
      targetText: formatCentsForInput(goal.targetCents, currency),
      currentText: goal.currentCents > 0 ? formatCentsForInput(goal.currentCents, currency) : '',
      deadline: goal.deadline ?? '',
      color: goal.color ?? '#16A34A',
      notes: goal.notes ?? '',
    };
  }
  if (template) {
    return {
      editingId: null,
      name: template.name,
      icon: template.icon,
      targetText: formatCentsForInput(template.targetCents, currency),
      currentText: '',
      deadline: '',
      color: template.color,
      notes: '',
    };
  }
  return {
    editingId: null,
    name: '',
    icon: '🎯',
    targetText: '',
    currentText: '',
    deadline: '',
    color: '#16A34A',
    notes: '',
  };
}

export function FinanceGoalModal({
  draft: initialDraft,
  currency,
  onSave,
  onDelete,
  onClose,
}: {
  draft: GoalDraft;
  currency: CurrencyCode;
  onSave: (goal: FinanceGoal) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}) {
  const stage = useModalStage();

  const [draft, setDraft] = useState<GoalDraft>(initialDraft);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  useFocusTrap(dialogRef, true);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const currencySymbol = FINANCE_CURRENCIES.find((c) => c.code === currency)?.symbol ?? 'R$';

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const name = draft.name.trim();
    if (!name) {
      setError('Informe o nome da meta ou reserva.');
      nameRef.current?.focus();
      return;
    }
    const targetCents = parseMoneyInputToCents(draft.targetText);
    if (targetCents <= 0) {
      setError('Informe um valor alvo maior que zero.');
      return;
    }
    const currentCents = draft.currentText.trim()
      ? parseMoneyInputToCents(draft.currentText)
      : 0;

    onSave({
      id: draft.editingId ?? makeFinanceGoalId(),
      name: name.slice(0, 60),
      targetCents,
      currentCents,
      ...(draft.deadline ? { deadline: draft.deadline } : {}),
      color: draft.color,
      ...(draft.icon.trim() ? { icon: draft.icon.trim().slice(0, 16) } : {}),
      ...(draft.notes.trim() ? { notes: draft.notes.trim().slice(0, 200) } : {}),
    });
  };

  return (
    <div className="picker-backdrop" data-motion={stage} role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className="fin-modal" data-motion={stage}
        role="dialog"
        aria-modal="true"
        aria-label={draft.editingId ? 'Editar meta' : 'Nova meta ou reserva'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fin-modal-head">
          <h2 className="fin-modal-title">
            {draft.editingId ? 'Editar meta / caixinha' : 'Nova meta ou reserva'}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="fin-modal-body">
          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-goal-name">Nome da meta</label>
              <input
                ref={nameRef}
                id="fin-goal-name"
                type="text"
                className="fin-input"
                placeholder="Ex.: Reserva de emergência, Viagem"
                maxLength={60}
                value={draft.name}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, name: e.target.value }));
                  if (error) setError(null);
                }}
              />
            </div>

            <div className="fin-form-field">
              <label htmlFor="fin-goal-icon">Ícone / Emoji</label>
              <input
                id="fin-goal-icon"
                type="text"
                className="fin-input"
                placeholder="🎯"
                maxLength={12}
                value={draft.icon}
                onChange={(e) => setDraft((p) => ({ ...p, icon: e.target.value }))}
              />
            </div>
          </div>

          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-goal-target">Valor alvo ({currencySymbol})</label>
              <input
                id="fin-goal-target"
                type="text"
                inputMode="decimal"
                className="fin-input"
                placeholder="10000,00"
                value={draft.targetText}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, targetText: e.target.value }));
                  if (error) setError(null);
                }}
              />
            </div>

            <div className="fin-form-field">
              <label htmlFor="fin-goal-current">Já guardado ({currencySymbol})</label>
              <input
                id="fin-goal-current"
                type="text"
                inputMode="decimal"
                className="fin-input"
                placeholder="0,00"
                value={draft.currentText}
                onChange={(e) => setDraft((p) => ({ ...p, currentText: e.target.value }))}
              />
            </div>
          </div>

          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-goal-deadline">Prazo desejado (opcional)</label>
              <input
                id="fin-goal-deadline"
                type="date"
                className="fin-input"
                value={draft.deadline}
                onChange={(e) => setDraft((p) => ({ ...p, deadline: e.target.value }))}
              />
            </div>

            <div className="fin-form-field">
              <label>Cor</label>
              <div className="fin-swatches">
                {COLOR_SWATCHES.slice(1).map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`fin-swatch${draft.color.toUpperCase() === hex ? ' is-selected' : ''}`}
                    style={{ background: hex }}
                    aria-label={`Cor ${hex}`}
                    onClick={() => setDraft((p) => ({ ...p, color: hex }))}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="fin-form-field">
            <label htmlFor="fin-goal-notes">Observações (opcional)</label>
            <input
              id="fin-goal-notes"
              type="text"
              className="fin-input"
              placeholder="Ex.: CDB liquidez diária, aporte todo dia 5…"
              maxLength={200}
              value={draft.notes}
              onChange={(e) => setDraft((p) => ({ ...p, notes: e.target.value }))}
            />
          </div>

          {error && (
            <p style={{ margin: 0, fontSize: 'var(--text-13)', color: 'var(--danger)' }} role="alert">
              {error}
            </p>
          )}

          <div className="fin-modal-foot">
            <div className="fin-modal-foot-left">
              {draft.editingId && onDelete && (
                <button
                  type="button"
                  className="fin-btn-danger"
                  onClick={() => onDelete(draft.editingId!)}
                >
                  <TrashIcon size={14} />
                  <span>Excluir</span>
                </button>
              )}
            </div>
            <div className="fin-modal-foot-right">
              <button type="button" className="spec-ghost-btn" onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="spec-primary-btn">
                {draft.editingId ? 'Salvar' : 'Criar meta'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─────────────────────────── Goal Contribution Modal ─────────────────────────── */

export function GoalContributionModal({
  goal,
  accounts,
  currency,
  todayIso,
  onSubmit,
  onClose,
}: {
  goal: FinanceGoal;
  accounts: readonly FinanceAccount[];
  currency: CurrencyCode;
  todayIso: string;
  onSubmit: (deltaCents: number, options: { date: string; note?: string; accountId?: string }) => void;
  onClose: () => void;
}) {
  const stage = useModalStage();

  const [mode, setMode] = useState<'deposit' | 'withdraw'>('deposit');
  const [amountText, setAmountText] = useState('');
  const [date, setDate] = useState(todayIso);
  const [note, setNote] = useState('');
  const [accountId, setAccountId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const amtRef = useRef<HTMLInputElement>(null);
  useFocusTrap(dialogRef, true);

  useEffect(() => {
    amtRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const currencySymbol = FINANCE_CURRENCIES.find((c) => c.code === currency)?.symbol ?? 'R$';
  const liquidAccounts = accounts.filter((a) => !a.archived && a.type !== 'credit');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const abs = parseMoneyInputToCents(amountText);
    if (abs <= 0) {
      setError('Informe um valor maior que zero.');
      return;
    }
    const delta = mode === 'deposit' ? abs : -abs;
    onSubmit(delta, {
      date,
      note: note.trim() || undefined,
      accountId: accountId || undefined,
    });
  };

  return (
    <div className="picker-backdrop" data-motion={stage} role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className="fin-modal" data-motion={stage}
        role="dialog"
        aria-modal="true"
        aria-label={`Movimentar ${goal.name}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fin-modal-head">
          <h2 className="fin-modal-title">
            {goal.icon || '🎯'} {goal.name}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="fin-modal-body">
          <div className="fin-kind-toggle" role="radiogroup" aria-label="Operação">
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'deposit'}
              className={`fin-kind-btn fin-kind-btn--income${mode === 'deposit' ? ' is-active' : ''}`}
              onClick={() => setMode('deposit')}
            >
              Aportar (+)
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'withdraw'}
              className={`fin-kind-btn${mode === 'withdraw' ? ' is-active' : ''}`}
              onClick={() => setMode('withdraw')}
            >
              Resgatar (−)
            </button>
          </div>

          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-gc-amt">Valor ({currencySymbol})</label>
              <input
                ref={amtRef}
                id="fin-gc-amt"
                type="text"
                inputMode="decimal"
                className="fin-input"
                placeholder="250,00"
                value={amountText}
                onChange={(e) => {
                  setAmountText(e.target.value);
                  if (error) setError(null);
                }}
              />
            </div>
            <div className="fin-form-field">
              <label htmlFor="fin-gc-date">Data</label>
              <input
                id="fin-gc-date"
                type="date"
                className="fin-input"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>

          {liquidAccounts.length > 0 && (
            <div className="fin-form-field">
              <label htmlFor="fin-gc-acc">Conta de referência (opcional)</label>
              <select
                id="fin-gc-acc"
                className="fin-input"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                <option value="">Apenas registrar na meta</option>
                {liquidAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="fin-form-field">
            <label htmlFor="fin-gc-note">Observação (opcional)</label>
            <input
              id="fin-gc-note"
              type="text"
              className="fin-input"
              placeholder="Ex.: Aporte do 13º, sobra do mês…"
              maxLength={120}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {error && (
            <p style={{ margin: 0, fontSize: 'var(--text-13)', color: 'var(--danger)' }} role="alert">
              {error}
            </p>
          )}

          <div className="fin-modal-foot">
            <div className="fin-modal-foot-left" />
            <div className="fin-modal-foot-right">
              <button type="button" className="spec-ghost-btn" onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="spec-primary-btn">
                {mode === 'deposit' ? 'Registrar aporte' : 'Registrar resgate'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─────────────────────────── CSV / OFX Statement Import Modal ─────────────────────────── */

export function StatementImportModal({
  accounts,
  existingItems,
  currency,
  onImport,
  onClose,
}: {
  accounts: readonly FinanceAccount[];
  existingItems: readonly FinanceItem[];
  currency: CurrencyCode;
  onImport: (items: FinanceItem[]) => void;
  onClose: () => void;
}) {
  const stage = useModalStage();

  const activeAccounts = accounts.filter((a) => !a.archived);
  const [targetAccountId, setTargetAccountId] = useState(activeAccounts[0]?.id ?? '');
  const [rawText, setRawText] = useState('');
  const [rows, setRows] = useState<ImportedStatementRow[]>([]);
  const [markPaid, setMarkPaid] = useState(true);
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useFocusTrap(dialogRef, true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const parseText = (text: string) => {
    setRawText(text);
    setRows(parseStatementImport(text, existingItems));
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        parseText(reader.result);
      }
    };
    reader.readAsText(file, 'UTF-8');
  };

  const flipKinds = () => {
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        kind: r.kind === 'income' ? 'expense' : 'income',
      })),
    );
  };

  const selectedCount = useMemo(() => rows.filter((r) => r.selected).length, [rows]);

  const handleConfirm = () => {
    const items = buildItemsFromImport(rows, targetAccountId || undefined, markPaid);
    if (items.length > 0) onImport(items);
  };

  return (
    <div className="picker-backdrop" data-motion={stage} role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className="fin-modal fin-modal--wide" data-motion={stage}
        role="dialog"
        aria-modal="true"
        aria-label="Importar extrato CSV ou OFX"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fin-modal-head">
          <h2 className="fin-modal-title">Importar extrato (CSV ou OFX)</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="fin-modal-body">
          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-imp-acc">Vincular à conta / cartão</label>
              <select
                id="fin-imp-acc"
                className="fin-input"
                value={targetAccountId}
                onChange={(e) => setTargetAccountId(e.target.value)}
              >
                <option value="">Sem conta vinculada</option>
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({getAccountTypeMeta(acc.type).shortLabel})
                  </option>
                ))}
              </select>
            </div>

            <div className="fin-form-field">
              <label>Arquivo do banco</label>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.ofx,.txt"
                style={{ display: 'none' }}
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
              <button
                type="button"
                className="spec-ghost-btn fin-imp-file-btn"
                onClick={() => fileRef.current?.click()}
              >
                <UploadIcon size={14} />
                <span>Escolher .csv ou .ofx</span>
              </button>
            </div>
          </div>

          <div className="fin-form-field">
            <label htmlFor="fin-imp-text">Ou cole o conteúdo CSV / OFX abaixo</label>
            <textarea
              id="fin-imp-text"
              className="fin-input fin-textarea"
              rows={4}
              placeholder={'Data;Descrição;Valor\n15/12/2026;iFood;-48,90\n05/12/2026;Salário;6500,00'}
              value={rawText}
              onChange={(e) => parseText(e.target.value)}
            />
          </div>

          {rows.length > 0 && (
            <>
              <div className="fin-imp-toolbar">
                <span>
                  <strong>{rows.length}</strong> encontrados · <strong>{selectedCount}</strong> selecionados
                </span>
                <div className="fin-sort-controls">
                  <button type="button" className="spec-ghost-btn" onClick={flipKinds}>
                    <ArrowLeftRightIcon size={12} />
                    <span>Inverter +/−</span>
                  </button>
                  <label className="fin-check-row" style={{ fontSize: 'var(--text-12)' }}>
                    <input
                      type="checkbox"
                      checked={markPaid}
                      onChange={(e) => setMarkPaid(e.target.checked)}
                    />
                    <span>Já efetivados</span>
                  </label>
                </div>
              </div>

              <div className="fin-imp-list" role="region" aria-label="Prévia da importação">
                {rows.map((r) => {
                  const cat = getCategoryMeta(r.category);
                  return (
                    <label
                      key={r.id}
                      className={`fin-imp-row${r.possibleDuplicate ? ' is-dup' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={r.selected}
                        onChange={() =>
                          setRows((prev) =>
                            prev.map((x) => (x.id === r.id ? { ...x, selected: !x.selected } : x)),
                          )
                        }
                      />
                      <span className="fin-imp-date">{r.date.split('-').reverse().join('/')}</span>
                      <span className="fin-imp-name">
                        <FinanceBadge
                          item={{
                            name: r.name,
                            icon: r.detectedBrandId,
                            category: r.category,
                          }}
                          size="xs"
                        />
                        <span>{r.name}</span>
                        {r.possibleDuplicate && (
                          <span className="fin-row-tag fin-row-tag--overdue">Possível duplicada</span>
                        )}
                      </span>
                      <span className="fin-imp-cat" style={{ color: cat.color }}>
                        {cat.label}
                      </span>
                      <strong className={r.kind === 'income' ? 'fin-pos-text' : ''}>
                        {r.kind === 'income' ? '+' : '−'}
                        {formatMoney(r.amountCents, currency)}
                      </strong>
                    </label>
                  );
                })}
              </div>
            </>
          )}

          <div className="fin-modal-foot">
            <div className="fin-modal-foot-left" />
            <div className="fin-modal-foot-right">
              <button type="button" className="spec-ghost-btn" onClick={onClose}>
                Cancelar
              </button>
              <button
                type="button"
                className="spec-primary-btn"
                disabled={selectedCount === 0}
                onClick={handleConfirm}
              >
                Importar {selectedCount > 0 ? `(${selectedCount})` : ''}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
