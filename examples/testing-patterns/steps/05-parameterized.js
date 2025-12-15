function calculateTotal(items) {
  let total = 0
  for (const item of items) {
    total += item.price * item.quantity
  }
  return total
}

describe('calculateTotal', () => {
  test.each([
    { items: [{ price: 10, quantity: 2 }], expected: 20, desc: 'single item' },
    { items: [{ price: 10, quantity: 2 }, { price: 5, quantity: 3 }], expected: 35, desc: 'multiple items' },
    { items: [], expected: 0, desc: 'empty array' },
    { items: [{ price: 10, quantity: 0 }], expected: 0, desc: 'zero quantity' },
    { items: [{ price: 0, quantity: 5 }], expected: 0, desc: 'zero price' },
  ])('$desc returns $expected', ({ items, expected }) => {
    expect(calculateTotal(items)).toBe(expected)
  })
})
