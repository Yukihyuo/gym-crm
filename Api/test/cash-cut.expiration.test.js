import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import cron from 'node-cron'

import CashCut from '../src/models/CashCut.js'
import { assertUsableCashCut, expireStaleCashCuts } from '../src/services/CashCut.services.js'
import { CASH_CUT_TIMEZONE, getCashCutDayStart } from '../src/utils/cashCutTime.utils.js'

test('el inicio del día corresponde a la medianoche de Ciudad de México', () => {
  const cases = [
    ['2026-12-12T00:07:00Z', '2026-12-11T06:00:00.000Z'],
    ['2026-12-12T00:10:00Z', '2026-12-11T06:00:00.000Z'],
    ['2026-12-12T05:59:59Z', '2026-12-11T06:00:00.000Z'],
    ['2026-12-12T06:00:00Z', '2026-12-12T06:00:00.000Z'],
    ['2026-06-12T06:00:00Z', '2026-06-12T06:00:00.000Z'],
  ]

  for (const [now, expected] of cases) {
    assert.equal(getCashCutDayStart(new Date(now)).toISOString(), expected)
  }
})

test('el límite no depende de la zona horaria del proceso', () => {
  const script = `
    import { getCashCutDayStart } from './src/utils/cashCutTime.utils.js'
    console.log(getCashCutDayStart(new Date('2026-12-12T00:10:00Z')).toISOString())
    console.log(getCashCutDayStart(new Date('2026-12-12T06:00:00Z')).toISOString())
  `

  for (const timezone of ['UTC', 'Europe/Berlin', 'America/Mexico_City']) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: new URL('..', import.meta.url),
      env: { ...process.env, TZ: timezone },
      encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(result.stdout.trim().split(/\r?\n/), [
      '2026-12-11T06:00:00.000Z',
      '2026-12-12T06:00:00.000Z',
    ])
  }
})

test('la caja sigue usable a las 18:07 y vence al llegar a la medianoche mexicana', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-12T00:07:00Z') })
  const cashCut = {
    _id: 'cut-1',
    storeId: 'store-1',
    status: 'pending',
    openingDate: new Date('2026-12-11T13:27:00Z'),
  }
  const update = t.mock.method(CashCut, 'updateMany', async (filter, changes) => {
    if (filter._id === cashCut._id && cashCut.status === filter.status &&
        cashCut.openingDate < filter.openingDate.$lt) {
      Object.assign(cashCut, changes.$set)
      return { modifiedCount: 1 }
    }
    return { modifiedCount: 0 }
  })
  t.mock.method(CashCut, 'findById', async () => cashCut)

  assert.equal(await assertUsableCashCut(cashCut._id, { storeId: cashCut.storeId }), cashCut)
  assert.equal(cashCut.status, 'pending')
  assert.equal(update.mock.calls[0].arguments[0].openingDate.$lt.toISOString(), '2026-12-11T06:00:00.000Z')

  t.mock.timers.setTime(new Date('2026-12-12T06:00:00Z').getTime())
  await assert.rejects(
    assertUsableCashCut(cashCut._id, { storeId: cashCut.storeId }),
    { code: 'CASH_CUT_EXPIRED', statusCode: 409 }
  )
  assert.equal(cashCut.status, 'incomplete')
  assert.equal(cashCut.closingDate.toISOString(), '2026-12-12T06:00:00.000Z')
})

test('la expiración preserva los filtros y no vence una apertura exactamente a medianoche', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-12T06:10:00Z') })
  const update = t.mock.method(CashCut, 'updateMany', async () => ({ modifiedCount: 0 }))

  assert.equal(await expireStaleCashCuts({ staffId: 'staff-1' }), 0)
  const [filter, changes] = update.mock.calls[0].arguments
  assert.equal(filter.staffId, 'staff-1')
  assert.equal(filter.status, 'pending')
  assert.deepEqual(filter.openingDate, { $lt: new Date('2026-12-12T06:00:00Z') })
  assert.deepEqual(changes.$set, {
    status: 'incomplete',
    closingDate: new Date('2026-12-12T06:10:00Z'),
  })
})

test('el cron de caja se registra a las 00:10 en la misma zona de vencimiento', async (t) => {
  const scheduled = []
  t.mock.method(cron, 'schedule', (expression, callback, options) => {
    scheduled.push({ expression, callback, options })
  })
  await import('../src/services/Cronjobs.services.js')

  const cashCutCron = scheduled.find((job) => job.expression === '10 0 * * *')
  assert.ok(cashCutCron)
  assert.equal(cashCutCron.options.timezone, CASH_CUT_TIMEZONE)

  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-12T06:10:00Z') })
  const update = t.mock.method(CashCut, 'updateMany', async () => ({ modifiedCount: 0 }))
  await cashCutCron.callback()
  assert.equal(update.mock.calls[0].arguments[0].openingDate.$lt.toISOString(), '2026-12-12T06:00:00.000Z')
})

test('node-cron programa el siguiente cierre a las 00:10 de Ciudad de México', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-12T00:00:00Z') })
  const task = cron.schedule('10 0 * * *', () => {}, { timezone: CASH_CUT_TIMEZONE })
  try {
    assert.equal(task.getNextRun().toISOString(), '2026-12-12T06:10:00.000Z')
    t.mock.timers.setTime(new Date('2026-12-12T06:10:00Z').getTime())
    assert.equal(task.getNextRun().toISOString(), '2026-12-13T06:10:00.000Z')
  } finally {
    task.destroy()
  }
})
