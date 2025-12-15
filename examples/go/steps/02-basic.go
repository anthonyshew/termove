func getUser(id string) (*User, error) {
	user, err := db.Find(id)
	if err != nil {
		return nil, err
	}
	return user, nil
}
