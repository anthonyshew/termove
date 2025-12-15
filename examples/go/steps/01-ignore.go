func getUser(id string) *User {
	user, _ := db.Find(id)
	return user
}
