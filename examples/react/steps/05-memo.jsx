const Counter = memo(function Counter({ initialValue = 0 }) {
  const [count, setCount] = useState(initialValue)

  const increment = useCallback(() => {
    setCount(prev => prev + 1)
  }, [])

  return (
    <div>
      <p>{count}</p>
      <button onClick={increment}>
        Increment
      </button>
    </div>
  )
})
