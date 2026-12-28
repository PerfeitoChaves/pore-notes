import type { FinanceAccount } from '../lib/finances.ts';
import { getFinanceBrand, matchFinanceBankBrand } from './financeBrands.ts';

export interface FinanceCardPreset {
  id: string;
  bankId: string;
  name: string;
  tierLabel: string;
  /** Compile-time literal path under public/finance/cards/. */
  imagePath: string;
  accent: string;
  /** Variant keywords used to auto-select the card tier from the account name. */
  aliases: readonly string[];
}

export const FINANCE_CARD_PRESETS: readonly FinanceCardPreset[] = [
  // Nubank
  {
    id: 'nubank',
    bankId: 'nubank',
    name: 'Nubank Mastercard',
    tierLabel: 'Gold / Platinum',
    imagePath: '/finance/cards/nubank.webp',
    accent: '#820AD1',
    aliases: ['roxinho', 'gold', 'nubank'],
  },
  {
    id: 'nubank-ultravioleta',
    bankId: 'nubank',
    name: 'Nubank Ultravioleta',
    tierLabel: 'Mastercard Black',
    imagePath: '/finance/cards/nubank-ultravioleta.webp',
    accent: '#4C1D95',
    aliases: ['ultravioleta', 'uv', 'black', 'metal'],
  },
  {
    id: 'nubank-croma',
    bankId: 'nubank',
    name: 'Nubank Croma',
    tierLabel: 'Mastercard Platinum',
    imagePath: '/finance/cards/nubank-croma.webp',
    accent: '#6D28D9',
    aliases: ['croma'],
  },
  // Inter
  {
    id: 'inter',
    bankId: 'inter',
    name: 'Inter Mastercard',
    tierLabel: 'Gold / Platinum',
    imagePath: '/finance/cards/inter.webp',
    accent: '#FF7A00',
    aliases: ['inter', 'gold', 'platinum'],
  },
  {
    id: 'inter-black',
    bankId: 'inter',
    name: 'Inter Prime Black',
    tierLabel: 'Mastercard Black',
    imagePath: '/finance/cards/inter-black.webp',
    accent: '#18181B',
    aliases: ['prime', 'win', 'black'],
  },
  // Itaú
  {
    id: 'itau',
    bankId: 'itau',
    name: 'Itaú Platinum',
    tierLabel: 'Mastercard Platinum',
    imagePath: '/finance/cards/itau.webp',
    accent: '#EC7000',
    aliases: ['itau', 'click', 'platinum'],
  },
  {
    id: 'itau-uniclass',
    bankId: 'itau',
    name: 'Itaú Uniclass',
    tierLabel: 'Mastercard Black',
    imagePath: '/finance/cards/itau-uniclass.webp',
    accent: '#1E293B',
    aliases: ['uniclass'],
  },
  {
    id: 'itau-personnalite',
    bankId: 'itau',
    name: 'Itaú Personnalité',
    tierLabel: 'Mastercard Black',
    imagePath: '/finance/cards/itau-personnalite.webp',
    accent: '#0F172A',
    aliases: ['personnalite', 'personalite', 'the one', 'black', 'infinite'],
  },
  // Bradesco
  {
    id: 'bradesco',
    bankId: 'bradesco',
    name: 'Bradesco Visa Infinite',
    tierLabel: 'Visa Infinite',
    imagePath: '/finance/cards/bradesco.webp',
    accent: '#CC092F',
    aliases: ['bradesco', 'visa', 'infinite'],
  },
  {
    id: 'bradesco-black',
    bankId: 'bradesco',
    name: 'Bradesco Black',
    tierLabel: 'Mastercard Black',
    imagePath: '/finance/cards/bradesco-black.webp',
    accent: '#18181B',
    aliases: ['black', 'mastercard'],
  },
  // Santander
  {
    id: 'santander',
    bankId: 'santander',
    name: 'Santander Elite',
    tierLabel: 'Mastercard Platinum',
    imagePath: '/finance/cards/santander.webp',
    accent: '#EC0000',
    aliases: ['santander', 'elite', 'sx', 'free'],
  },
  {
    id: 'santander-unique',
    bankId: 'santander',
    name: 'Santander Unique',
    tierLabel: 'Mastercard Black',
    imagePath: '/finance/cards/santander-unique.webp',
    accent: '#7F1D1D',
    aliases: ['unique', 'unlimited', 'black'],
  },
  // Banco do Brasil
  {
    id: 'bb',
    bankId: 'bb',
    name: 'Ourocard Fácil',
    tierLabel: 'Visa Internacional',
    imagePath: '/finance/cards/bb.webp',
    accent: '#0038A8',
    aliases: ['ourocard', 'facil', 'bb'],
  },
  {
    id: 'bb-infinite',
    bankId: 'bb',
    name: 'BB Visa Infinite',
    tierLabel: 'Visa Infinite',
    imagePath: '/finance/cards/bb-infinite.webp',
    accent: '#1E3A8A',
    aliases: ['infinite', 'altus', 'estilo', 'black'],
  },
  // Caixa
  {
    id: 'caixa',
    bankId: 'caixa',
    name: 'Caixa Sim',
    tierLabel: 'Elo Nacional',
    imagePath: '/finance/cards/caixa.webp',
    accent: '#005CA9',
    aliases: ['caixa', 'sim', 'elo'],
  },
  {
    id: 'caixa-black',
    bankId: 'caixa',
    name: 'Caixa Black',
    tierLabel: 'Mastercard Black',
    imagePath: '/finance/cards/caixa-black.webp',
    accent: '#0F172A',
    aliases: ['black', 'infinite', 'icone'],
  },
  // BTG Pactual
  {
    id: 'btg',
    bankId: 'btg',
    name: 'BTG Pactual Black',
    tierLabel: 'Mastercard Black',
    imagePath: '/finance/cards/btg.webp',
    accent: '#001E62',
    aliases: ['btg', 'black', 'ultrablue'],
  },
  {
    id: 'btg-platinum',
    bankId: 'btg',
    name: 'BTG Pactual Platinum',
    tierLabel: 'Mastercard Platinum',
    imagePath: '/finance/cards/btg-platinum.webp',
    accent: '#1E3A8A',
    aliases: ['platinum', 'opcao avancada'],
  },
  // C6 Bank
  {
    id: 'c6',
    bankId: 'c6',
    name: 'C6 Bank Platinum',
    tierLabel: 'Mastercard Platinum',
    imagePath: '/finance/cards/c6.webp',
    accent: '#18181B',
    aliases: ['c6', 'platinum', 'standard'],
  },
  {
    id: 'c6-carbon',
    bankId: 'c6',
    name: 'C6 Carbon',
    tierLabel: 'Mastercard Black',
    imagePath: '/finance/cards/c6-carbon.webp',
    accent: '#111827',
    aliases: ['carbon', 'graphene', 'black'],
  },
  // PicPay
  {
    id: 'picpay',
    bankId: 'picpay',
    name: 'PicPay Card',
    tierLabel: 'Mastercard',
    imagePath: '/finance/cards/picpay.webp',
    accent: '#21C25E',
    aliases: ['picpay', 'platinum'],
  },
  {
    id: 'picpay-black',
    bankId: 'picpay',
    name: 'PicPay Black',
    tierLabel: 'Mastercard Black',
    imagePath: '/finance/cards/picpay-black.webp',
    accent: '#18181B',
    aliases: ['black', 'epic'],
  },
  // Mercado Pago
  {
    id: 'mercadopago',
    bankId: 'mercadopago',
    name: 'Mercado Pago Visa',
    tierLabel: 'Visa Gold',
    imagePath: '/finance/cards/mercadopago.webp',
    accent: '#009EE3',
    aliases: ['mercado pago', 'mercadopago'],
  },
  // XP
  {
    id: 'xp',
    bankId: 'xp',
    name: 'XP Visa Infinite',
    tierLabel: 'Visa Infinite',
    imagePath: '/finance/cards/xp.webp',
    accent: '#18181B',
    aliases: ['xp', 'infinite', 'one', 'legacy'],
  },
  // Wise
  {
    id: 'wise',
    bankId: 'wise',
    name: 'Wise Multimoeda',
    tierLabel: 'Débito Internacional',
    imagePath: '/finance/cards/wise.webp',
    accent: '#163300',
    aliases: ['wise', 'transferwise'],
  },
  // Nomad
  {
    id: 'nomad',
    bankId: 'nomad',
    name: 'Nomad Explorer',
    tierLabel: 'Visa Infinite',
    imagePath: '/finance/cards/nomad.webp',
    accent: '#18181B',
    aliases: ['nomad', 'explorer'],
  },
  // Sicredi
  {
    id: 'sicredi',
    bankId: 'sicredi',
    name: 'Sicredi Platinum',
    tierLabel: 'Mastercard Platinum',
    imagePath: '/finance/cards/sicredi.webp',
    accent: '#3FA110',
    aliases: ['sicredi', 'platinum'],
  },
  {
    id: 'sicredi-black',
    bankId: 'sicredi',
    name: 'Sicredi Black',
    tierLabel: 'Mastercard Black',
    imagePath: '/finance/cards/sicredi-black.webp',
    accent: '#14532D',
    aliases: ['black', 'infinite'],
  },
] as const;

const CARD_BY_ID = new Map<string, FinanceCardPreset>(
  FINANCE_CARD_PRESETS.map((c) => [c.id, c]),
);

const CARDS_BY_BANK = new Map<string, FinanceCardPreset[]>();
for (const card of FINANCE_CARD_PRESETS) {
  const list = CARDS_BY_BANK.get(card.bankId) ?? [];
  list.push(card);
  CARDS_BY_BANK.set(card.bankId, list);
}

function normalizeCardText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function getFinanceCardPreset(cardArtId: string | undefined): FinanceCardPreset | undefined {
  if (!cardArtId) return undefined;
  return CARD_BY_ID.get(cardArtId.trim().toLowerCase());
}

export function getFinanceCardsForBank(bankId: string | undefined): readonly FinanceCardPreset[] {
  if (!bankId) return [];
  return CARDS_BY_BANK.get(bankId.trim().toLowerCase()) ?? [];
}

export function resolveFinanceCardArt(
  account: Pick<FinanceAccount, 'name' | 'institution' | 'icon' | 'cardArt'>,
): FinanceCardPreset | undefined {
  const rawArt = account.cardArt?.trim() ?? '';
  if (rawArt.startsWith('media:')) return undefined;
  if (rawArt) {
    const explicit = getFinanceCardPreset(rawArt);
    if (explicit) return explicit;
  }

  const iconBrand = account.icon?.trim() ? getFinanceBrand(account.icon) : undefined;
  const bankBrand =
    (iconBrand?.isBank ? iconBrand : undefined) ??
    matchFinanceBankBrand(account.institution, account.name);
  if (!bankBrand) return undefined;

  const bankCards = getFinanceCardsForBank(bankBrand.id);
  if (bankCards.length === 0) return undefined;

  const hay = ` ${normalizeCardText(account.name)} `;
  // Match longer/more specific tier aliases first (skip index 0 generic bank name match until fallback).
  const variantMatches: { card: FinanceCardPreset; len: number }[] = [];
  for (let i = 1; i < bankCards.length; i += 1) {
    const card = bankCards[i];
    for (const alias of card.aliases) {
      const norm = normalizeCardText(alias);
      if (norm && hay.includes(` ${norm} `)) {
        variantMatches.push({ card, len: norm.length });
      }
    }
  }
  if (variantMatches.length > 0) {
    variantMatches.sort((a, b) => b.len - a.len);
    return variantMatches[0].card;
  }

  return bankCards[0];
}
