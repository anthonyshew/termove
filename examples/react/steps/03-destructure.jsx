function Counter({ initialValue = 0 }) {
  const [count, setCount] = useState(initialValue)

  return (
    <div>
      <p>{count}</p>
      <button onClick={() => setCount(count + 1)}>
        Increment
      </button>
    </div>
  )
}
