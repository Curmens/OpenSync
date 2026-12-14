//go:build windows

package runproc

import "os/exec"

// OwnGroup is a no-op on Windows, where Interrupt and Stop kill the process itself.
func OwnGroup(cmd *exec.Cmd) {}

func ownsGroup(cmd *exec.Cmd) bool { return false }

func interruptGroup(pid int) {}

func killGroup(pid int) {}
