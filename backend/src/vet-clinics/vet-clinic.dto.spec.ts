import { CreateVetClinicDto, UpdateVetClinicDto } from "./vet-clinic.dto";

describe("vet clinic request conversion", () => {
  it("normalizes contact fields on creation", () => {
    const dto = Object.assign(new CreateVetClinicDto(), {
      name: " Clinic ",
      email: " vet@example.com ",
      phone: " 123 ",
      address: " Street ",
    });
    expect(dto.toCommand(true, "actor")).toEqual({
      name: "Clinic",
      email: "vet@example.com",
      phone: "123",
      address: "Street",
      isTest: true,
      actorUserId: "actor",
    });
    expect(
      Object.assign(new CreateVetClinicDto(), { name: "Clinic" }).toCommand(
        false,
        "actor",
      ),
    ).toMatchObject({ email: null, phone: null, address: null });
  });
  it("distinguishes omitted and cleared contact fields on update", () => {
    const dto = Object.assign(new UpdateVetClinicDto(), {
      name: " Clinic ",
      email: " vet@example.com ",
      phone: "",
      address: null,
    });
    expect(dto.toCommand("id", false, "actor")).toEqual({
      id: "id",
      isTest: false,
      actorUserId: "actor",
      name: "Clinic",
      email: "vet@example.com",
      phone: null,
      address: null,
    });
    expect(new UpdateVetClinicDto().toCommand("id", false, "actor")).toEqual({
      id: "id",
      isTest: false,
      actorUserId: "actor",
      name: undefined,
      email: undefined,
      phone: undefined,
      address: undefined,
    });
  });
});
