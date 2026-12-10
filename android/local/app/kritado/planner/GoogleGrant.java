package app.kritado.planner;

// The standalone SDK-only build runs on devices without Google Play services.
final class GoogleGrant {
    private final MainActivity app;
    GoogleGrant(MainActivity app){this.app=app;}
    boolean available(){return false;}
    String token(){return "";}
    void clear(){}
    void authorize(int ticket,boolean interactive){app.fail(ticket,"This build has no Google Play services integration.");}
    void result(int result,android.content.Intent intent){}
}
