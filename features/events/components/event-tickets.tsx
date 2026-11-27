import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Group, Row } from '@/ui/grouped-list';
import { SectionHeader } from '@/ui/section-header';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { formatBrl, type TicketLots } from '../utils/cheers-tickets';

interface EventTicketsProps {
  tickets: TicketLots;
}

/** "sáb, 22 ago · 15:00" — quando o lote fecha. */
const formatEndsAt = (date: Date) => {
  const locale = getDateLocale();
  const day = date
    .toLocaleDateString(locale, { weekday: 'short', day: '2-digit', month: 'short' })
    .replace(/\./g, '')
    .replace(/ de /g, ' ');
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return `${day} · ${time}`;
};

/**
 * Lotes da Cheers ao vivo: disponíveis (com preço e prazo) e esgotados (pra mostrar
 * a progressão). Lotes encerrados/bloqueados e restritos (Clube Cheers, sócio)
 * ficam de fora — o aluno não consegue comprar. Sem nada pra mostrar, não renderiza.
 */
export const EventTickets = ({ tickets }: EventTicketsProps) => {
  const { t } = useTranslation();
  const lots = tickets.lots.filter(
    (lot) => !lot.restricted && (lot.status === 'available' || lot.status === 'sold_out')
  );
  if (lots.length === 0) return null;

  return (
    <View>
      <SectionHeader
        className="px-1"
        title={t('events.tickets')}
        detail={tickets.soldOut ? t('events.soldOut') : null}
      />
      <Group footer={t('events.pricesFromCheers')}>
        {lots.map((lot) => {
          const soldOut = lot.status === 'sold_out';
          return (
            <Row
              key={lot.id}
              title={lot.title || t('events.lot')}
              subtitle={
                !soldOut && lot.endsAt
                  ? t('events.lotUntil', { date: formatEndsAt(lot.endsAt) })
                  : null
              }
              value={
                soldOut
                  ? t('events.soldOut')
                  : lot.price === 0
                    ? t('events.free')
                    : formatBrl(lot.price)
              }
            />
          );
        })}
      </Group>
    </View>
  );
};
