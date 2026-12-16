import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import CashCut from '../src/models/CashCut.js'
import { routeConfig } from '../src/routes/CashCuts.js'

test('el detalle del corte solicita el nombre del cliente de cada suscripción', async (t) => {
  const cashCut = {
    _id: 'corte-1',
    subscriptionAssignmentIds: [
      { _id: 'asignacion-1', clientId: { profile: { names: 'Ana', lastNames: 'Pérez' } }, pricePaid: 150 },
      { _id: 'asignacion-2', clientId: null, pricePaid: 100 },
    ],
  }
  let populateOptions
  t.mock.method(CashCut, 'findById', function (id) {
    assert.equal(id, 'corte-1')
    const query = new this.Query()
    query.exec = async function () {
      populateOptions = this._mongooseOptions.populate
      return cashCut
    }
    return query
  })

  const app = express()
  app.use(routeConfig.path, routeConfig.router)
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))

  const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/cash-cuts/getById/corte-1`)
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.deepEqual(body.cashCut, cashCut)
  assert.equal(populateOptions.subscriptionAssignmentIds.populate[0].path, 'clientId')
  assert.equal(populateOptions.subscriptionAssignmentIds.populate[0].select, 'profile.names profile.lastNames')
  assert.ok(populateOptions.staffId)
  assert.ok(populateOptions.salesIds)
  assert.ok(populateOptions.expensesIds)
})
