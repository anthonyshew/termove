func getUser(id string) (*User, error) {
	user, err := db.Find(id)
	if err != nil {
		return nil, fmt.Errorf("find user %s: %w", id, err)
	}
	return user, nil
}
