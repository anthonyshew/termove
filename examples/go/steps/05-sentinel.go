var ErrNotFound = errors.New("not found")

type NotFoundError struct{ ID string }

func (e *NotFoundError) Error() string { return "user not found: " + e.ID }
func (e *NotFoundError) Is(t error) bool { return t == ErrNotFound }

func getUser(id string) (*User, error) {
	user, err := db.Find(id)
	if err != nil {
		return nil, &NotFoundError{ID: id}
	}
	return user, nil
}

// Usage: errors.Is(err, ErrNotFound)
