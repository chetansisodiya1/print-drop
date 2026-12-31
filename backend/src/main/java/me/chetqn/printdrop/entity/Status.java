package me.chetqn.printdrop.entity;

public enum Status {
    UPLOADING, SUBMITTED, ACCEPTED, PRINTING, READY_FOR_PICKUP,
    COLLECTED, CANCELLED, REJECTED, EXPIRED;

    public boolean allowsStaffChangeTo(Status next) {
        return switch (this) {
            case SUBMITTED -> next == ACCEPTED || next == REJECTED;
            case ACCEPTED -> next == PRINTING;
            case PRINTING -> next == READY_FOR_PICKUP;
            case READY_FOR_PICKUP -> next == COLLECTED;
            default -> false;
        };
    }

    public boolean printable() {
        return this == ACCEPTED || this == PRINTING;
    }

    public boolean closed() {
        return this == COLLECTED || this == CANCELLED || this == REJECTED || this == EXPIRED;
    }
}
