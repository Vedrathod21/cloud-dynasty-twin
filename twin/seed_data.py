"""Synthetic ERP seed data ("Aurelia Industrial Works").

ALL VALUES ARE SYNTHETIC. They are shaped like ERPNext master data
(Supplier, Item, BOM, Workstation, Sales demand) so the same pipeline can be
fed from a real ERPNext site through erpnext_connector.py.
"""
from .model import Model, Supplier, Material, Product, Workstation


def build_seed_model() -> Model:
    m = Model()
    for s in [
        Supplier("SUP-APEX", "Apex Metals", 5, 0.20),
        Supplier("SUP-MAGX", "Magnetix Components", 14, 0.25),
        Supplier("SUP-CULN", "CuLine Wire", 7, 0.20),
        Supplier("SUP-ELEC", "ElectroSource", 10, 0.30),
        Supplier("SUP-SEAL", "SealTech Packaging", 4, 0.15),
    ]:
        m.suppliers[s.id] = s

    for mat in [
        Material("RM-STEEL", "Steel housing blank", 90, "SUP-APEX", 200),
        Material("RM-CAST", "Pump casting", 260, "SUP-APEX", 100),
        Material("RM-MAGNET", "Magnet set", 210, "SUP-MAGX", 150),
        Material("RM-COPPER", "Copper winding kit", 55, "SUP-CULN", 300),
        Material("RM-PCB", "Control PCB", 95, "SUP-ELEC", 200),
        Material("RM-MCU", "Microcontroller", 60, "SUP-ELEC", 250),
        Material("RM-SEAL", "Seal kit", 45, "SUP-SEAL", 200),
        Material("RM-PACK", "Packaging set", 15, "SUP-SEAL", 500),
    ]:
        m.materials[mat.id] = mat

    for p in [
        Product("FG-PUMP", "HydroPump HP-100", 980, 42, 0.30),
        Product("FG-MOTOR", "ServoMotor SM-200", 720, 60, 0.28),
        Product("FG-CTRL", "Control Unit CU-300", 300, 35, 0.35),
    ]:
        m.products[p.id] = p

    m.bom = {
        "FG-PUMP": {"RM-STEEL": 2, "RM-CAST": 1, "RM-SEAL": 1, "RM-PACK": 1},
        "FG-MOTOR": {"RM-STEEL": 1, "RM-MAGNET": 1, "RM-COPPER": 2, "RM-MCU": 1, "RM-PACK": 1},
        "FG-CTRL": {"RM-PCB": 1, "RM-MCU": 1, "RM-PACK": 1},
    }

    for w in [
        Workstation("WS-CNC", "CNC Machining", 2, 20, 0.85, 5, 8, 0.92, 0.97, 30, 45),
        Workstation("WS-ASSY", "Assembly Line", 6, 16, 0.95, 7, 8, 0.92, 0.97, 26, 8),
        Workstation("WS-TEST", "Test & QA", 2, 12, 0.90, 3, 8, 0.92, 0.97, 34, 20),
    ]:
        m.workstations[w.id] = w

    m.routing = {
        "FG-PUMP": {"WS-CNC": 0.30, "WS-ASSY": 0.35, "WS-TEST": 0.10},
        "FG-MOTOR": {"WS-CNC": 0.20, "WS-ASSY": 0.25, "WS-TEST": 0.08},
        "FG-CTRL": {"WS-CNC": 0.05, "WS-ASSY": 0.30, "WS-TEST": 0.12},
    }
    return m
