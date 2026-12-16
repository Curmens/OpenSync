package apikey

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"openrouting/internal/config"
)

type Key struct {
	Name     string    `json:"name"`
	Prefix   string    `json:"prefix"`
	Hash     string    `json:"hash"`
	Created  time.Time `json:"created"`
	LastUsed time.Time `json:"last_used,omitempty"`
}

type Store struct{ Path string }

type keyFile struct {
	Keys []Key `json:"keys"`
}

const tokenPrefix = "or-"

var validName = regexp.MustCompile(`^[A-Za-z0-9._-]{1,64}$`)

func DefaultStore() Store {
	return Store{Path: filepath.Join(config.Home(), "api-keys.json")}
}

func (s Store) List() ([]Key, error) {
	data, err := os.ReadFile(s.Path)
	if errors.Is(err, fs.ErrNotExist) {
		return []Key{}, nil
	}
	if err != nil {
		return nil, err
	}
	var stored keyFile
	if err := json.Unmarshal(data, &stored); err != nil {
		return nil, err
	}
	return stored.Keys, nil
}

func (s Store) Create(name string) (string, Key, error) {
	if !validName.MatchString(name) {
		return "", Key{}, fmt.Errorf("invalid API key name %q: use 1-64 letters, digits, dots, underscores, or hyphens", name)
	}
	keys, err := s.List()
	if err != nil {
		return "", Key{}, err
	}
	for _, k := range keys {
		if k.Name == name {
			return "", Key{}, fmt.Errorf("API key %q already exists", name)
		}
	}
	var random [32]byte
	if _, err := rand.Read(random[:]); err != nil {
		return "", Key{}, err
	}
	token := tokenPrefix + base64.RawURLEncoding.EncodeToString(random[:])
	k := Key{Name: name, Prefix: token[:10], Hash: tokenHash(token), Created: time.Now().UTC()}
	if err := s.write(append(keys, k)); err != nil {
		return "", Key{}, err
	}
	return token, k, nil
}

func (s Store) Revoke(name string) error {
	keys, err := s.List()
	if err != nil {
		return err
	}
	for i, k := range keys {
		if k.Name == name {
			return s.write(append(keys[:i], keys[i+1:]...))
		}
	}
	return fmt.Errorf("no API key named %q", name)
}

func (s Store) Verify(token string) (Key, bool) {
	if !strings.HasPrefix(token, tokenPrefix) {
		return Key{}, false
	}
	keys, err := s.List()
	if err != nil {
		return Key{}, false
	}
	hash := []byte(tokenHash(token))
	match := -1
	for i, k := range keys {
		equal := subtle.ConstantTimeCompare(hash, []byte(k.Hash))
		match = subtle.ConstantTimeSelect(equal, i, match)
	}
	if match < 0 {
		return Key{}, false
	}
	return keys[match], true
}

func (s Store) Touch(name string, t time.Time) error {
	keys, err := s.List()
	if err != nil {
		return err
	}
	for i, k := range keys {
		if k.Name == name {
			keys[i].LastUsed = t
			return s.write(keys)
		}
	}
	return fmt.Errorf("no API key named %q", name)
}

func tokenHash(token string) string {
	hash := sha256.Sum256([]byte(token))
	return hex.EncodeToString(hash[:])
}

func (s Store) write(keys []Key) error {
	dir := filepath.Dir(s.Path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".api-keys-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	encodeErr := json.NewEncoder(f).Encode(keyFile{Keys: keys})
	closeErr := f.Close()
	if encodeErr != nil {
		return encodeErr
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), s.Path)
}
