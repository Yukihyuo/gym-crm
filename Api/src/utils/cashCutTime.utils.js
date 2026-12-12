import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc.js'
import timezone from 'dayjs/plugin/timezone.js'

dayjs.extend(utc)
dayjs.extend(timezone)

export const CASH_CUT_TIMEZONE = 'America/Mexico_City'

export const getCashCutDayStart = (date = new Date()) =>
  dayjs(date).tz(CASH_CUT_TIMEZONE).startOf('day').toDate()
