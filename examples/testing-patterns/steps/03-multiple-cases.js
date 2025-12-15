function calculateTotal(items) {
  let total = 0
  for (const item of items) {
    total += item.price * item.quantity
  }
  return total
}

test('calculates total for single item', () => {
  const items = [{ price: 10, quantity: 2 }]
  expect(calculateTotal(items)).toBe(20)
})

test('calculates total for multiple items', () => {
  const items = [
    { price: 10, quantity: 2 },
    { price: 5, quantity: 3 }
  ]
  expect(calculateTotal(items)).toBe(35)
})
