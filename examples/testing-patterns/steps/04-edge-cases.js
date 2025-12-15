function calculateTotal(items) {
  let total = 0
  for (const item of items) {
    total += item.price * item.quantity
  }
  return total
}

describe('calculateTotal', () => {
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

  test('returns 0 for empty array', () => {
    expect(calculateTotal([])).toBe(0)
  })

  test('handles zero quantity', () => {
    const items = [{ price: 10, quantity: 0 }]
    expect(calculateTotal(items)).toBe(0)
  })
})
