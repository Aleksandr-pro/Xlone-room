pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        // Tesseract4Android (OCR для импорта со скриншота) публикуется на JitPack.
        maven { url = uri("https://jitpack.io") }
    }
}
rootProject.name = "XLMusic"
include(":app")
