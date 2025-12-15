function calculateTotal(items) {
  let total = 0
  for (const item of items) {
    total += item.price * item.quantity
  }
  return total
}

test('calculates total', () => {
  const items = [{ price: 10, quantity: 2 }]
  expect(calculateTotal(items)).toBe(20)
})
