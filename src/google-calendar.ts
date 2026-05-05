import { google } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';

/**
 * Google Calendar API 集成
 * 用于同步交易计划到用户的 Google Calendar
 */

export interface TradeEvent {
  ticker: string;
  action: 'BUY' | 'SELL';
  quantity: number;
  targetPrice?: number;
  plannedDate: string; // YYYY-MM-DD
  notes?: string;
}

export interface CalendarEvent {
  id: string;
  summary: string;
  description?: string;
  start: {
    date: string; // YYYY-MM-DD
  };
  end: {
    date: string;
  };
}

/**
 * 创建交易日历事件
 */
export async function createTradeCalendarEvent(
  authClient: OAuth2Client,
  tradeEvent: TradeEvent
): Promise<CalendarEvent | null> {
  try {
    const calendar = google.calendar({ version: 'v3', auth: authClient });

    const summary = `[${tradeEvent.action}] ${tradeEvent.ticker} × ${tradeEvent.quantity} shares`;
    
    const description = [
      `Action: ${tradeEvent.action}`,
      `Ticker: ${tradeEvent.ticker}`,
      `Quantity: ${tradeEvent.quantity}`,
      tradeEvent.targetPrice ? `Target Price: $${tradeEvent.targetPrice.toFixed(2)}` : null,
      tradeEvent.notes ? `Notes: ${tradeEvent.notes}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    const event: any = {
      summary,
      description,
      start: {
        date: tradeEvent.plannedDate,
      },
      end: {
        date: tradeEvent.plannedDate,
      },
      reminders: {
        useDefault: true,
      },
    };

    const response = await calendar.events.insert({
      calendarId: 'primary',
      requestBody: event,
    });

    if (!response.data.id) {
      console.error('Failed to create calendar event - no ID returned');
      return null;
    }

    return {
      id: response.data.id,
      summary: response.data.summary || summary,
      description: response.data.description,
      start: {
        date: response.data.start?.date || tradeEvent.plannedDate,
      },
      end: {
        date: response.data.end?.date || tradeEvent.plannedDate,
      },
    };
  } catch (error) {
    console.error('Error creating calendar event:', error);
    return null;
  }
}

/**
 * 删除日历事件
 */
export async function deleteTradeCalendarEvent(
  authClient: OAuth2Client,
  eventId: string
): Promise<boolean> {
  try {
    const calendar = google.calendar({ version: 'v3', auth: authClient });
    await calendar.events.delete({
      calendarId: 'primary',
      eventId,
    });
    return true;
  } catch (error) {
    console.error('Error deleting calendar event:', error);
    return false;
  }
}

/**
 * 获取未来 N 天的交易日历事件
 */
export async function getUpcomingTradeEvents(
  authClient: OAuth2Client,
  daysAhead: number = 90
): Promise<CalendarEvent[]> {
  try {
    const calendar = google.calendar({ version: 'v3', auth: authClient });

    const now = new Date();
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + daysAhead);

    const response = await calendar.events.list({
      calendarId: 'primary',
      timeMin: now.toISOString(),
      timeMax: futureDate.toISOString(),
      q: '[BUY] OR [SELL]', // 搜索交易计划事件
      singleEvents: true,
      orderBy: 'startTime',
    });

    return (response.data.items || []).map((event) => ({
      id: event.id || '',
      summary: event.summary || '',
      description: event.description,
      start: {
        date: event.start?.date || event.start?.dateTime?.split('T')[0] || '',
      },
      end: {
        date: event.end?.date || event.end?.dateTime?.split('T')[0] || '',
      },
    }));
  } catch (error) {
    console.error('Error fetching calendar events:', error);
    return [];
  }
}

/**
 * 更新日历事件
 */
export async function updateTradeCalendarEvent(
  authClient: OAuth2Client,
  eventId: string,
  updates: Partial<TradeEvent>
): Promise<boolean> {
  try {
    const calendar = google.calendar({ version: 'v3', auth: authClient });

    // 获取现有事件
    const existing = await calendar.events.get({
      calendarId: 'primary',
      eventId,
    });

    if (!existing.data) {
      return false;
    }

    // 更新字段
    const updatedEvent: any = {
      ...existing.data,
    };

    if (updates.ticker || updates.action || updates.quantity) {
      const action = updates.action || existing.data.summary?.split(']')[0].substring(1).trim();
      const ticker = updates.ticker || existing.data.summary?.split(' ')[1];
      const quantity = updates.quantity || parseInt(existing.data.summary?.split('×')[1]?.trim() || '0');
      
      updatedEvent.summary = `[${action}] ${ticker} × ${quantity} shares`;
    }

    await calendar.events.update({
      calendarId: 'primary',
      eventId,
      requestBody: updatedEvent,
    });

    return true;
  } catch (error) {
    console.error('Error updating calendar event:', error);
    return false;
  }
}
