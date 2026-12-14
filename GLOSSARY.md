# LOQ Monitor

A read-only view of the health of one laptop's hardware.

## Language

**Sensor service**:
The background program that reads the hardware and sends each **Snapshot**.
_Avoid_: Backend, server, daemon

**Page**:
One of the views of the main window, opened by its tab or number key.
_Avoid_: Tab (that is the button), screen, view

**Windows check**:
A diagnosis tool of Windows that the app runs when asked and that repairs nothing.
_Avoid_: Test, scan, fix

**Snapshot**:
All values the sensor service measured at one moment.
_Avoid_: Frame, sample

**Reading**:
One measured value in a **Snapshot**, such as a temperature, a fill level or a speed.
_Avoid_: Metric, stat

**Limit**:
A value at which a **Reading** starts to need attention.
_Avoid_: Threshold, boundary

**Drive life**:
The share of its rated endurance that a drive reports as remaining.
_Avoid_: Health, wear

**Level**:
How much attention a **Reading** needs: Normal, Warning or Critical.
_Avoid_: State, status, severity

**Finding**:
A **Reading**, a condition or a recorded problem whose **Level** is Warning or Critical.
_Avoid_: Alert, issue

**Change**:
A Windows update or graphics driver install, listed next to problems to show timing.
_Avoid_: Cause, modification

**Flight record**:
The **Readings** of the last 10 minutes of one past run of the sensor service, kept on disk.
_Avoid_: Black box, crash dump

**Program**:
All running processes with one name, added together: a browser with many processes is one program. The **Sensor service** ranks programs by CPU, memory, GPU, disk and network use.
_Avoid_: App, application, process (a process is one part of a program)
