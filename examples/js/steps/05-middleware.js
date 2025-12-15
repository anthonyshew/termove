const validatePagination = (req, res, next) => {
  const { limit = 10 } = req.query
  if (limit > 100) {
    return res.status(400).json({ error: 'Limit cannot exceed 100' })
  }
  next()
}

app.get('/users', validatePagination, async (req, res) => {
  try {
    const { limit = 10, offset = 0 } = req.query
    const users = await db.query('SELECT * FROM users LIMIT ? OFFSET ?', [limit, offset])
    res.json({ data: users, pagination: { limit, offset } })
  } catch (error) {
    console.error(error)
    res.status(500).json({ error: 'Internal server error' })
  }
})
