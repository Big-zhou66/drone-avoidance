# -*- coding: utf-8 -*-
"""Vehicle model for the UAV: kinematic limits, battery and energy.

All values are engineering defaults for a small multi-rotor (quadrotor)
flying a low-altitude inspection mission.  They are intentionally kept in
one dataclass so that experiments can override them.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class VehicleConfig:
    # ---- kinematics -----------------------------------------------------
    cruise_speed: float = 6.0        # m/s (nominal cruise airspeed)
    max_speed: float = 15.0          # m/s
    max_accel: float = 2.5           # m/s^2
    max_decel: float = 3.0           # m/s^2
    max_lat_accel: float = 2.5       # m/s^2 (lateral acceleration in turns)
    max_climb_rate: float = 4.0      # m/s
    max_descent_rate: float = 5.0    # m/s
    max_yaw_rate_deg: float = 90.0   # deg/s
    radius: float = 0.5              # m (airframe / rotor footprint)

    # ---- battery / energy ----------------------------------------------
    battery_capacity_wh: float = 111.0
    battery_usable_frac: float = 0.8
    battery_reserve_frac: float = 0.25
    hover_power_w: float = 260.0     # propulsion + avionics in hover
    speed_power_w: float = 2.2       # W per (m/s)^2 forward-flight drag
    climb_power_w: float = 95.0      # W per m/s extra when climbing
    start_soc: float = 1.0           # fraction of *usable* energy at takeoff

    @property
    def usable_wh(self) -> float:
        return self.battery_capacity_wh * self.battery_usable_frac

    @property
    def reserve_wh(self) -> float:
        return self.usable_wh * self.battery_reserve_frac

    @property
    def start_wh(self) -> float:
        return self.usable_wh * self.start_soc

    def power_w(self, airspeed: float, climb_rate: float) -> float:
        """Simple quadrotor power model (hover + drag + climb)."""
        v = max(0.0, float(airspeed))
        vz = max(0.0, float(climb_rate))
        return self.hover_power_w + self.speed_power_w * v * v + self.climb_power_w * vz

    def to_dict(self) -> dict:
        d = asdict(self)
        d["usable_wh"] = round(self.usable_wh, 2)
        d["reserve_wh"] = round(self.reserve_wh, 2)
        return d